/** Interactive 2.5D restaurant stage. All game rules stay in the domain. */
import { createMemo, For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import {
  RUSH_DURATION,
  rushActionableTickets,
  rushDeadline,
  rushSecondsLeft,
  type RushAction,
  type RushEvent,
  type RushState,
  type RushTicket,
} from "../domain/rushGame";

const ASSET_BASE = `${import.meta.env.BASE_URL}assets/lunch-shift/diorama`;
const ASSETS = {
  room: `${ASSET_BASE}/room-base.webp`,
  chef: `${ASSET_BASE}/chef.webp`,
  clerk: `${ASSET_BASE}/clerk.webp`,
  runner: `${ASSET_BASE}/runner.webp`,
  customer: `${ASSET_BASE}/customer.webp`,
  stove: `${ASSET_BASE}/stove-module.webp`,
  chefBurst: `${ASSET_BASE}/chef-burst.webp`,
  customerUpset: `${ASSET_BASE}/customer-upset.webp`,
  flameBurst: `${ASSET_BASE}/flame-burst.webp`,
  plateBurst: `${ASSET_BASE}/plate-burst.webp`,
} as const;

function ticketDeadline(ticket: RushTicket) {
  return rushDeadline(ticket);
}

function requestLabel(ticket: RushTicket) {
  return `${ticket.urgent ? "加急" : "普通"}顾客 ${ticket.id} 号：${ticket.request}`;
}

function eventTextFor(pulse: RushEvent) {
  const { type } = pulse;
  if (type === "served")
    return pulse.onTime
      ? `+${pulse.points ?? 0} 分 · 连击 ×${pulse.combo ?? 0}${pulse.urgent ? " · 加急准时" : ""}`
      : `晚送 +${pulse.points ?? 0} 分 · 连击中断`;
  if (type === "ready") return "出锅！选票送餐";
  if (type === "wrong") return "错单！整单返工 · 连击中断";
  if (type === "lost") return "超时离席 · 这一单没赶上";
  if (type === "cook") return "滋啦！猛火开锅";
  if (type === "serve") return "餐盘出发！";
  if (type === "confirm") return "人工核对中 · 1.2 秒";
  if (type === "confirmed") return "模糊单已确认";
  if (type === "intake") return "小票接好！";
  return "";
}

export function RushDiorama(props: {
  state: () => RushState;
  started: () => boolean;
  playing: () => boolean;
  automatic: () => boolean;
  onAction: (action: RushAction) => void;
  selected: Accessor<number | null>;
  onSelect: (id: number) => void;
  eventPulse: Accessor<RushEvent[]>;
  hitstop: Accessor<boolean>;
}) {
  const state = () => props.state();
  const visible = createMemo(() =>
    state().tickets.filter(
      (ticket) => ticket.arrival <= state().tick && !["served", "lost"].includes(ticket.status),
    ),
  );
  const requests = createMemo(() =>
    visible()
      .filter((ticket) => ["incoming", "confirming"].includes(ticket.status))
      .sort((a, b) => ticketDeadline(a) - ticketDeadline(b))
      .map((ticket) => ticket.id),
  );
  const rack = createMemo(() =>
    visible()
      .filter((ticket) => ["queued", "ready"].includes(ticket.status))
      .sort(
        (a, b) =>
          (a.status === "ready" ? -1 : 0) - (b.status === "ready" ? -1 : 0) ||
          ticketDeadline(a) - ticketDeadline(b),
      )
      .map((ticket) => ticket.id),
  );
  const actionEnabled = () => props.started() && props.playing() && !props.automatic();
  const events = createMemo(() => props.eventPulse());
  const busy = (station: 0 | 1) =>
    visible().find(
      (ticket) => ticket.station === station && ["cooking", "rework"].includes(ticket.status),
    );
  const selectedQueued = () =>
    visible().find((ticket) => ticket.id === props.selected() && ticket.status === "queued");
  const stoveCards = createMemo(() => [{ station: 0 as const }, { station: 1 as const }]);
  const readyPass = () => visible().find((ticket) => ticket.status === "ready");
  const runnerBusy = () => visible().some((ticket) => ticket.status === "delivering");
  const stationEvents = (station: 0 | 1) =>
    events().filter(
      (pulse) =>
        pulse.station === station &&
        (pulse.type === "cook" || pulse.type === "ready" || pulse.type === "wrong"),
    );
  const toastEvents = () =>
    events()
      .filter((pulse) => ["ready", "served", "wrong", "lost"].includes(pulse.type))
      .slice(-2);
  const errorEvents = () =>
    events().filter((pulse) => pulse.type === "wrong" || pulse.type === "lost");
  const shortcut = (ticketId: number) =>
    rushActionableTickets(state()).findIndex((ticket) => ticket.id === ticketId) + 1;
  const activityCount = (statuses: string[]) =>
    visible().filter((ticket) => statuses.includes(ticket.status)).length;
  const announcement = () => {
    const pulse = events()
      .filter((item) => ["served", "wrong", "lost", "confirmed"].includes(item.type))
      .at(-1);
    return pulse ? eventTextFor(pulse) : "";
  };

  return (
    <div
      class={`rush-diorama is-ready${props.playing() ? " is-playing" : ""}${props.hitstop() ? " is-hitstop" : ""}${events().some((pulse) => pulse.type === "wrong" || pulse.type === "lost") ? " has-error-event" : ""}`}
      aria-label="餐馆午高峰舞台"
      data-tick={state().tick}
      data-event-key={events().at(-1)?.eventId ?? 0}
      role="group"
    >
      <span class="rush-diorama-chip" aria-hidden="true">
        <i />
        {props.started() ? (props.playing() ? "午市营业中" : "营业暂停") : "小满餐馆 · 尚未开门"}
      </span>
      <div class="rush-diorama-counts" aria-hidden="true">
        <span>接单 {activityCount(["incoming", "confirming"])}</span>
        <span>厨房 {activityCount(["queued", "cooking", "rework"])}</span>
        <span>出餐 {activityCount(["ready", "delivering"])}</span>
      </div>

      <div
        class={`rush-request-rack${requests().length === 0 ? " is-empty" : ""}`}
        aria-label="顾客点单"
        role="group"
      >
        <For each={requests()}>
          {(ticketId) => {
            const ticket = () => state().tickets.find((item) => item.id === ticketId)!;
            return (
              <div
                data-request-id={ticketId}
                class={`rush-stage-request${ticket().urgent ? " is-urgent" : ""}${ticket().suspicious ? " is-suspicious" : ""}${rushSecondsLeft(ticket(), state().tick) <= 4.5 ? " is-critical" : ""}${ticket().status === "confirming" ? " is-confirming" : ""}`}
              >
                <button
                  aria-label={
                    ticket().status === "confirming"
                      ? `${requestLabel(ticket())}，正在人工确认`
                      : `${requestLabel(ticket())}，点击接单`
                  }
                  disabled={!actionEnabled() || ticket().status !== "incoming"}
                  onClick={() => props.onAction({ type: "intake", id: ticket().id })}
                  type="button"
                >
                  <Show when={ticket().status === "incoming" && shortcut(ticketId) <= 6}>
                    <em class="rush-customer-shortcut">{shortcut(ticketId)}</em>
                  </Show>
                  <small>
                    {ticket().status === "confirming"
                      ? "前台核对中"
                      : ticket().urgent
                        ? "⚡ 先做我！"
                        : ticket().suspicious
                          ? "? 模糊订单"
                          : "顾客说"}
                  </small>
                  <strong>{ticket().request}</strong>
                  <span class="rush-request-meta">
                    <span>
                      {ticket().urgent ? "加急" : "普通"} · {ticket().cook / 10}s 炉时
                    </span>
                    <span>
                      {ticket().status === "confirming"
                        ? `核实 ${Math.max(0, ((ticket().finish ?? 0) - state().tick) / 10).toFixed(1)}s`
                        : `${rushSecondsLeft(ticket(), state().tick).toFixed(0)}s 离席`}
                    </span>
                  </span>
                </button>
                <Show when={ticket().suspicious && ticket().status !== "confirming"}>
                  <button
                    aria-label={`人工确认 ${ticket().id} 号模糊订单，花费 1.2 秒`}
                    class="rush-stage-confirm"
                    disabled={!actionEnabled()}
                    onClick={() => props.onAction({ type: "confirm", id: ticket().id })}
                    type="button"
                  >
                    人工确认 · 1.2s
                  </button>
                </Show>
              </div>
            );
          }}
        </For>
      </div>

      <div
        class={`rush-ticket-rack${rack().length === 0 ? " is-empty" : ""}`}
        aria-label="厨房小票"
        data-visible-ticket-count={rack().length}
        role="group"
      >
        <For each={rack()}>
          {(ticketId) => {
            const ticket = () => state().tickets.find((item) => item.id === ticketId)!;
            const selected = () => props.selected() === ticketId;
            return (
              <div
                class={`rush-stage-ticket-wrap${ticket().status === "ready" ? " has-ready" : ""}${selected() ? " has-selected" : ""}${ticket().suspicious && ticket().status === "queued" ? " has-confirm" : ""}`}
              >
                <button
                  aria-pressed={selected() ? "true" : "false"}
                  aria-label={`${ticket().urgent ? "加急" : "普通"}小票 ${ticket().id} 号 ${ticket().dish}，${ticket().status === "ready" ? (runnerBusy() ? "成品待跑堂回位" : "点此出餐") : `${ticket().cook / 10} 秒炉时，${rushSecondsLeft(ticket(), state().tick).toFixed(0)} 秒离席`}`}
                  data-ticket-id={ticket().id}
                  class={`rush-stage-ticket${ticket().urgent ? " is-urgent" : ""}${ticket().suspicious ? " is-suspicious" : ""}${rushSecondsLeft(ticket(), state().tick) <= 4.5 ? " is-critical" : ""}${ticket().status === "ready" ? " is-ready" : ""}${selected() ? " is-selected" : ""}`}
                  disabled={
                    !actionEnabled() ||
                    !["queued", "ready"].includes(ticket().status) ||
                    (ticket().status === "ready" && runnerBusy())
                  }
                  onClick={() => {
                    if (ticket().status === "ready")
                      props.onAction({ type: "serve", id: ticket().id });
                    else props.onSelect(ticket().id);
                  }}
                  type="button"
                >
                  <Show when={shortcut(ticketId) <= 6}>
                    <em class="rush-ticket-shortcut">{shortcut(ticketId)}</em>
                  </Show>
                  <small>
                    {ticket().status === "ready"
                      ? runnerBusy()
                        ? "◷ 成品等跑堂回位"
                        : "✦ 成品小票 · 点我送出"
                      : `${ticket().urgent ? "⚡ 加急" : "厨房小票"} · ${ticket().id}号`}
                  </small>
                  <strong>{ticket().dish}</strong>
                  <span>
                    {ticket().status === "ready"
                      ? rushSecondsLeft(ticket(), state().tick) > 0
                        ? `准时奖励 ${rushSecondsLeft(ticket(), state().tick).toFixed(0)}s`
                        : "晚送仍得 +60 分"
                      : `${ticket().cook / 10}s 炉时 · ${rushSecondsLeft(ticket(), state().tick).toFixed(0)}s 离席`}
                  </span>
                </button>
                <Show when={ticket().suspicious && ticket().status === "queued"}>
                  <button
                    aria-label={`人工确认 ${ticket().id} 号模糊订单`}
                    class="rush-stage-confirm"
                    disabled={!actionEnabled()}
                    onClick={() => props.onAction({ type: "confirm", id: ticket().id })}
                    type="button"
                  >
                    ? 确认
                  </button>
                </Show>
              </div>
            );
          }}
        </For>
      </div>

      <div
        class={`rush-stage-scene${events().some((pulse) => pulse.type === "cook") ? " has-chef-burst" : ""}`}
      >
        <img class="rush-room-base" alt="" aria-hidden="true" src={ASSETS.room} />
        <div class="rush-stage-vignette" aria-hidden="true" />
        <img class="rush-actor rush-actor-clerk" alt="" aria-hidden="true" src={ASSETS.clerk} />
        <img
          class={`rush-actor rush-actor-chef${busy(0) || busy(1) ? " is-cooking" : ""}`}
          alt=""
          aria-hidden="true"
          src={ASSETS.chef}
        />
        <Show
          when={events()
            .filter((pulse) => pulse.type === "cook")
            .at(-1)}
          keyed
        >
          {(pulse) => (
            <img
              class="rush-actor rush-actor-chef has-chef-burst"
              alt=""
              aria-hidden="true"
              src={ASSETS.chefBurst}
              data-burst-key={pulse.eventId}
            />
          )}
        </Show>
        <img
          class={`rush-actor rush-actor-runner${visible().some((ticket) => ticket.status === "delivering") ? " is-running" : ""}`}
          alt=""
          aria-hidden="true"
          src={ASSETS.runner}
        />
        <Show
          when={errorEvents().at(-1)}
          fallback={
            <img
              class="rush-actor rush-actor-customer"
              alt=""
              aria-hidden="true"
              src={ASSETS.customer}
            />
          }
          keyed
        >
          {(pulse) => (
            <img
              class="rush-actor rush-actor-customer is-upset"
              alt=""
              aria-hidden="true"
              src={ASSETS.customerUpset}
              data-burst-key={pulse.eventId}
            />
          )}
        </Show>

        <div class="rush-stove-hotspots" aria-label="两口灶">
          <For each={stoveCards()}>
            {({ station }) => {
              const ticket = () => busy(station);
              const selected = () => selectedQueued();
              const flare = () => stationEvents(station).at(-1);
              return (
                <div
                  class={`rush-burner-wrap${ticket() ? " is-busy" : ""}${selected() && !ticket() ? " is-available" : ""}${flare() ? " has-flare" : ""}`}
                >
                  <Show when={flare() && flare()!.type !== "ready" ? flare() : undefined} keyed>
                    {(pulse) => (
                      <img
                        class={`rush-vfx-flame rush-vfx-flame--${pulse.type}`}
                        alt=""
                        src={ASSETS.flameBurst}
                        data-vfx-key={pulse.eventId}
                      />
                    )}
                  </Show>
                  <Show when={flare()?.type === "ready"}>
                    <span class="rush-ready-steam" aria-hidden="true">
                      ✦ ♨ ✦
                    </span>
                  </Show>
                  <span
                    class={`rush-burner-light${ticket() ? " is-cooking" : ""}${flare() ? ` rush-burner-light--${flare()!.type}` : ""}`}
                    aria-hidden="true"
                  />
                  <img class="rush-stove-module" src={ASSETS.stove} alt="" aria-hidden="true" />
                  <button
                    aria-label={
                      ticket()
                        ? `灶${station === 0 ? "A" : "B"}正在制作${ticket()!.dish}`
                        : `把选中的小票派进灶${station === 0 ? "A" : "B"}`
                    }
                    class={`rush-stage-burner${ticket() ? " is-busy" : ""}${selected() && !ticket() ? " is-available" : ""}`}
                    disabled={!actionEnabled() || Boolean(ticket()) || !selected()}
                    onClick={() =>
                      selected() && props.onAction({ type: "cook", id: selected()!.id, station })
                    }
                    type="button"
                  >
                    <span>灶 {station === 0 ? "A" : "B"}</span>
                    <strong>
                      {ticket()
                        ? ticket()!.status === "rework"
                          ? "整单返工"
                          : "烹制中"
                        : selected()
                          ? "点此下锅"
                          : "空闲"}
                    </strong>
                    <Show when={ticket()}>
                      {(active) => (
                        <i
                          style={{
                            transform: `scaleX(${Math.min(1, 1 - Math.max(0, active().finish! - state().tick) / active().cook)})`,
                          }}
                        />
                      )}
                    </Show>
                  </button>
                  <Show when={ticket()}>
                    {(active) => (
                      <span class="rush-steam" aria-hidden="true" data-ticket-id={active().id}>
                        ♨
                      </span>
                    )}
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
      </div>
      <div
        aria-label="出餐口"
        class={`rush-stage-pass-hotspot${readyPass() ? " is-ready" : ""}${runnerBusy() ? " is-busy" : ""}`}
        role="group"
      >
        <span>③ 出餐口</span>
        <strong>
          {readyPass()
            ? `热餐待送 · ${readyPass()!.id}号`
            : runnerBusy()
              ? "跑堂送餐中"
              : "等待成品"}
        </strong>
        <Show when={readyPass()}>
          {(ticket) => (
            <button
              aria-label={`出餐口送出 ${ticket().id} 号 ${ticket().dish}`}
              class="rush-pass-send"
              disabled={!actionEnabled() || runnerBusy()}
              onClick={() => props.onAction({ type: "serve", id: ticket().id })}
              type="button"
            >
              🥡 送餐
            </button>
          )}
        </Show>
      </div>
      <For each={events().filter((pulse) => pulse.type === "serve")}>
        {(pulse) => (
          <div
            class="rush-event-vfx rush-event-vfx--serve"
            aria-hidden="true"
            data-vfx-key={pulse.eventId}
          >
            <img class="rush-vfx-plate" alt="" src={ASSETS.plateBurst} />
          </div>
        )}
      </For>
      <For each={events().filter((pulse) => pulse.type === "wrong" || pulse.type === "lost")}>
        {(pulse) => (
          <div class="rush-error-impact" aria-hidden="true" data-impact-key={pulse.eventId} />
        )}
      </For>
      <For each={toastEvents()}>
        {(pulse) => (
          <div
            class={`rush-stage-toast rush-stage-toast--${pulse.type}`}
            data-toast-key={pulse.eventId}
            style={{
              "--toast-x": `${pulse.type === "served" ? 74 : pulse.type === "lost" ? 22 : 46 + (pulse.station ?? 0) * 17}%`,
              "--toast-y": `${pulse.type === "served" ? 63 : pulse.type === "lost" ? 73 : 48}%`,
            }}
          >
            {eventTextFor(pulse)}
          </div>
        )}
      </For>
      <Show when={state().tick >= RUSH_DURATION}>
        <div class="rush-settlement-toast" data-toast-key="settled">
          <strong>午市收档 · {state().score} 分</strong>
          <span>
            准时{" "}
            {state().tickets.filter((ticket) => ticket.status === "served" && ticket.onTime).length}{" "}
            · 晚送{" "}
            {
              state().tickets.filter((ticket) => ticket.status === "served" && !ticket.onTime)
                .length
            }{" "}
            · 离席 {state().tickets.filter((ticket) => ticket.status === "lost").length}
          </span>
        </div>
      </Show>
      <div class="sr-only" aria-live="polite">
        {state().tick >= RUSH_DURATION
          ? `午市收档，总分 ${state().score} 分，准时 ${state().tickets.filter((ticket) => ticket.status === "served" && ticket.onTime).length} 单。`
          : announcement()}
      </div>
    </div>
  );
}
