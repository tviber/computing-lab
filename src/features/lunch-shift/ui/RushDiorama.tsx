/** Interactive 2.5D restaurant stage. All game rules stay in the domain. */
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { Accessor } from "solid-js";
import {
  DELIVERY_TICKS,
  rushActionableTickets,
  rushDeadline,
  rushPatience,
  rushSecondsLeft,
  type RushAction,
  type RushEvent,
  type RushState,
  type RushTicket,
} from "../domain/rushGame";
import {
  actorFrame,
  DIORAMA_FRAMES,
  DIORAMA_STILLS,
  type ActorMotion,
  type DioramaRole,
} from "./dioramaFrames";
import "./rushDiorama.css";

function ticketDeadline(ticket: RushTicket) {
  return rushDeadline(ticket);
}

function eventTextFor(pulse: RushEvent) {
  const { type } = pulse;
  if (type === "served")
    return pulse.onTime
      ? `+${pulse.points ?? 0} 分 · 连击 ×${pulse.combo ?? 0}${pulse.urgent ? " · 加急准时" : ""}`
      : `晚送 +${pulse.points ?? 0} 分 · 连击中断`;
  if (type === "ready") return "出锅了！点小票送餐";
  if (type === "lost") return "等太久了，顾客离席";
  if (type === "cook") return "下锅了！";
  if (type === "serve") return "跑堂送餐中";
  if (type === "reserve") return "B 灶先留着，给后面的快菜";
  if (type === "arrive") return "新订单来了";
  return "";
}

/** Four layered frame images keep swaps local and avoid source flicker. */
function ActorRig(props: {
  role: DioramaRole;
  motion: ActorMotion;
  tick: number;
  reducedMotion: boolean;
  class?: string;
  style?: string;
  label?: string;
}) {
  const frame = () => actorFrame(props.role, props.motion, props.tick, props.reducedMotion);
  return (
    <span
      aria-hidden="true"
      class={`rush-actor rush-frame-rig${props.class ? ` ${props.class}` : ""}`}
      data-frame={frame()}
      data-motion={props.motion}
      data-role={props.role}
      style={props.style}
    >
      <For each={[...DIORAMA_FRAMES[props.role]]}>
        {(src, index) => (
          <img
            alt=""
            class={`rush-actor-layer${index() === frame() ? " is-active" : ""}`}
            draggable={false}
            src={src}
          />
        )}
      </For>
      <Show when={props.label}>
        <span class="sr-only">{props.label}</span>
      </Show>
    </span>
  );
}

export type RushDioramaAutomation = {
  intake: "manual" | "auto";
  kitchen: "manual" | "priority";
  delivery: "manual" | "auto";
};

export function RushDiorama(props: {
  state: () => RushState;
  started: () => boolean;
  playing: () => boolean;
  automatic: () => boolean;
  automation?: RushDioramaAutomation;
  onAction: (action: RushAction) => void;
  selected: Accessor<number | null>;
  onSelect: (id: number) => void;
  eventPulse: Accessor<RushEvent[]>;
  hitstop: Accessor<boolean>;
}) {
  const [reducedMotion, setReducedMotion] = createSignal(false);
  onSettled(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!media) return;
    setReducedMotion(media.matches);
    const onChange = () => setReducedMotion(media.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  });

  const state = () => props.state();
  const visible = createMemo(() =>
    state().tickets.filter(
      (ticket) => ticket.arrival <= state().tick && !["served", "lost"].includes(ticket.status),
    ),
  );
  const nextWave = () => state().tickets.find((ticket) => ticket.arrival > state().tick);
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
  const kitchenEnabled = () => actionEnabled() && props.automation?.kitchen === "manual";
  const deliveryEnabled = () => actionEnabled() && props.automation?.delivery === "manual";
  const events = createMemo(() => props.eventPulse());
  const latest = (types: readonly RushEvent["type"][]) =>
    events()
      .filter((pulse) => types.includes(pulse.type))
      .at(-1);
  const lastCook = () => latest(["cook"]);
  const lastError = () => latest(["lost"]);
  const lastServe = () => latest(["serve"]);
  const lastCustomerOutcome = () => latest(["served", "lost"]);
  const busy = (station: 0 | 1) =>
    visible().find((ticket) => ticket.station === station && ticket.status === "cooking");
  const selectedQueued = () =>
    visible().find((ticket) => ticket.id === props.selected() && ticket.status === "queued");
  const stoveCards = createMemo(() => [{ station: 0 as const }, { station: 1 as const }]);
  const readyPass = () =>
    visible()
      .filter((ticket) => ticket.status === "ready")
      .sort((a, b) => ticketDeadline(a) - ticketDeadline(b))[0];
  const runnerBusy = () => visible().some((ticket) => ticket.status === "delivering");
  const delivering = () => visible().find((ticket) => ticket.status === "delivering");
  const customerTicket = () =>
    [...visible()].sort((a, b) => ticketDeadline(a) - ticketDeadline(b))[0];
  const stationEvents = (station: 0 | 1) =>
    events().filter(
      (pulse) => pulse.station === station && (pulse.type === "cook" || pulse.type === "ready"),
    );
  const toastEvents = () =>
    events()
      .filter((pulse) => ["ready", "served", "lost", "reserve"].includes(pulse.type))
      .slice(-2);
  const shortcut = (ticketId: number) =>
    rushActionableTickets(state()).findIndex((ticket) => ticket.id === ticketId) + 1;
  const activityCount = (statuses: string[]) =>
    visible().filter((ticket) => statuses.includes(ticket.status)).length;
  const announcement = () => {
    const pulse = events()
      .filter((item) => ["served", "lost", "reserve"].includes(item.type))
      .at(-1);
    return pulse ? eventTextFor(pulse) : "";
  };

  const clerkMotion = (): ActorMotion =>
    visible().some((ticket) => ticket.status === "queued") ? "working" : "idle";
  const chefMotion = (): ActorMotion => {
    if (visible().some((ticket) => ticket.status === "cooking")) return "cooking";
    if (lastCook()) return "burst";
    return "idle";
  };
  const customerMotion = (): ActorMotion => {
    const outcome = lastCustomerOutcome();
    if (outcome?.type === "served") return "happy";
    if (outcome?.type === "lost") return "upset";
    const ticket = customerTicket();
    if (ticket && rushPatience(ticket, state().tick) < 0.35) return "worried";
    return props.started() ? "waiting" : "idle";
  };
  const runnerTravel = () => {
    const ticket = delivering();
    if (!ticket) return 0;
    const progress = Math.max(
      0,
      Math.min(1, 1 - Math.max(0, (ticket.finish ?? state().tick) - state().tick) / DELIVERY_TICKS),
    );
    const leg = progress <= 0.76 ? progress / 0.76 : (1 - progress) / 0.24;
    return Math.max(0, Math.min(1, leg));
  };
  const automationLabel = () => {
    const mode = props.automation;
    if (!mode) return null;
    if (mode.intake === "auto" && mode.kitchen === "priority" && mode.delivery === "auto")
      return "整店自动营业";
    if (mode.kitchen === "priority") return "规则选灶 · 你来送餐";
    return null;
  };

  return (
    <div
      class={`rush-diorama is-ready${props.playing() ? " is-playing" : ""}${props.hitstop() ? " is-hitstop" : ""}${events().some((pulse) => pulse.type === "lost") ? " has-error-event" : ""}${props.automation ? " is-automated" : ""}`}
      aria-label="餐馆营业舞台"
      data-tick={state().tick}
      data-event-key={events().at(-1)?.eventId ?? 0}
      role="group"
    >
      <span class="rush-diorama-chip" aria-hidden="true">
        <i />
        {props.started() ? (props.playing() ? "午市营业中" : "营业暂停") : "小满餐馆 · 尚未开门"}
      </span>
      <Show when={automationLabel()}>
        {(label) => (
          <span class="rush-automation-chip" aria-hidden="true">
            <b>现在</b>
            {label()}
          </span>
        )}
      </Show>
      <div class="rush-diorama-counts" aria-hidden="true">
        <span>待做 {activityCount(["queued"])}</span>
        <span>锅里 {activityCount(["cooking"])}</span>
        <span>待送 {activityCount(["ready", "delivering"])}</span>
      </div>
      <div class="rush-zone-tags" aria-hidden="true">
        <span data-zone="kitchen">厨房 · 双灶</span>
        <span data-zone="pass">出餐口 · 跑堂</span>
        <span data-zone="dining">顾客桌</span>
      </div>

      <Show when={nextWave()}>
        {(ticket) => (
          <div class="rush-wave-preview" aria-label="下一张小票">
            <small>
              下一单 · {Math.max(0, (ticket().arrival - state().tick) / 10).toFixed(1)}s 后
            </small>
            <strong>
              {ticket().urgent ? "⚡ 加急 " : ""}
              {ticket().dish}
            </strong>
            <span>要煮 {ticket().cook / 10}s · 先看预告，再决定要不要留灶</span>
          </div>
        )}
      </Show>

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
                class={`rush-stage-ticket-wrap${ticket().status === "ready" ? " has-ready" : ""}${selected() ? " has-selected" : ""}`}
              >
                <button
                  aria-pressed={selected() ? "true" : "false"}
                  aria-label={`${ticket().urgent ? "加急" : "普通"}小票 ${ticket().id} 号 ${ticket().dish}，${ticket().status === "ready" ? (runnerBusy() ? "成品待跑堂回位" : "点此出餐") : `要煮 ${ticket().cook / 10} 秒，还有 ${rushSecondsLeft(ticket(), state().tick).toFixed(0)} 秒离席`}`}
                  data-ticket-id={ticket().id}
                  class={`rush-stage-ticket${ticket().urgent ? " is-urgent" : ""}${rushSecondsLeft(ticket(), state().tick) <= 4.5 ? " is-critical" : ""}${ticket().status === "ready" ? " is-ready" : ""}${selected() ? " is-selected" : ""}`}
                  disabled={
                    (ticket().status === "ready" ? !deliveryEnabled() : !kitchenEnabled()) ||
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
                        : "✦ 成品好了 · 点我送出"
                      : `${ticket().urgent ? "⚡ 加急" : "厨房小票"} · ${ticket().id}号`}
                  </small>
                  <strong>{ticket().dish}</strong>
                  <span>
                    {ticket().status === "ready"
                      ? rushSecondsLeft(ticket(), state().tick) > 0
                        ? `${ticket().id}号桌 · 还剩 ${rushSecondsLeft(ticket(), state().tick).toFixed(1)}s`
                        : "晚送也有 +60 分"
                      : `要煮 ${ticket().cook / 10}s · ${rushSecondsLeft(ticket(), state().tick).toFixed(1)}s 离席`}
                  </span>
                </button>
              </div>
            );
          }}
        </For>
      </div>

      <div
        class={`rush-stage-scene${lastCook() ? " has-chef-burst" : ""}${lastError() ? " has-error-event" : ""}`}
      >
        <img class="rush-room-base" alt="" aria-hidden="true" src={DIORAMA_STILLS.room} />
        <div class="rush-stage-vignette" aria-hidden="true" />

        <ActorRig
          class={`rush-actor-clerk is-${clerkMotion()}`}
          motion={clerkMotion()}
          reducedMotion={reducedMotion()}
          role="clerk"
          tick={state().tick}
        />
        <ActorRig
          class={`rush-actor-chef is-${chefMotion()}`}
          motion={chefMotion()}
          reducedMotion={reducedMotion()}
          role="chef"
          tick={state().tick}
        />
        <Show when={lastCook()}>
          {(pulse) => (
            <>
              <ActorRig
                class="rush-actor-chef has-chef-burst"
                motion="burst"
                reducedMotion={reducedMotion()}
                role="chef"
                style={`--burst-key:${pulse().eventId}`}
                tick={state().tick}
              />
              <img
                class="rush-chef-burst-flash"
                alt=""
                aria-hidden="true"
                data-burst-key={pulse().eventId}
                src={DIORAMA_STILLS.chefBurst}
              />
            </>
          )}
        </Show>
        <Show when={runnerBusy()}>
          <svg
            aria-hidden="true"
            class="rush-runner-path"
            preserveAspectRatio="none"
            viewBox="0 0 1000 520"
          >
            <path d="M 712 410 C 760 432 806 392 848 344" />
          </svg>
        </Show>
        <ActorRig
          class={`rush-actor-runner${runnerBusy() ? " is-running" : ""}`}
          motion={runnerBusy() ? "running" : "idle"}
          reducedMotion={reducedMotion()}
          role="runner"
          style={`--runner-left:${(71 + runnerTravel() * 11).toFixed(1)}%;--runner-bottom:${(14 + runnerTravel() * 17).toFixed(1)}%`}
          tick={state().tick}
        />
        <Show when={lastServe()}>
          {(pulse) => (
            <img
              class="rush-runner-plate"
              alt=""
              aria-hidden="true"
              data-serve-key={pulse().eventId}
              src={DIORAMA_STILLS.plateBurst}
            />
          )}
        </Show>

        <ActorRig
          class={`rush-actor-customer is-${customerMotion()}`}
          motion={customerMotion() ?? "waiting"}
          reducedMotion={reducedMotion()}
          role="customer"
          tick={state().tick}
        />
        <Show when={customerMotion() === "happy"}>
          <span class="rush-customer-bubble is-happy" aria-hidden="true">
            <b>好吃！</b>
            <i>✦</i>
            <i>★</i>
          </span>
        </Show>
        <Show when={customerMotion() === "upset"}>
          <span class="rush-customer-bubble is-upset" aria-hidden="true">
            <b>等太久了！</b>
            <span>我先走了</span>
          </span>
        </Show>
        <Show when={customerMotion() === "worried"}>
          <span class="rush-customer-bubble is-worried" aria-hidden="true">
            <b>还要多久？</b>
            <span>顾客在看表</span>
          </span>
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
                        src={DIORAMA_STILLS.flameBurst}
                        data-vfx-key={pulse.eventId}
                      />
                    )}
                  </Show>
                  <Show when={ticket()}>
                    <ActorRig
                      class="rush-wok-frames"
                      motion="cooking"
                      reducedMotion={reducedMotion()}
                      role="wok"
                      tick={state().tick}
                    />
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
                  <img
                    class="rush-stove-module"
                    src={DIORAMA_STILLS.stove}
                    alt=""
                    aria-hidden="true"
                  />
                  <button
                    aria-label={
                      ticket()
                        ? `灶${station === 0 ? "A" : "B"}正在制作${ticket()!.dish}`
                        : `把选中的小票派进灶${station === 0 ? "A" : "B"}`
                    }
                    class={`rush-stage-burner${ticket() ? " is-busy" : ""}${selected() && !ticket() ? " is-available" : ""}`}
                    disabled={!kitchenEnabled() || Boolean(ticket()) || !selected()}
                    onClick={() =>
                      selected() && props.onAction({ type: "cook", id: selected()!.id, station })
                    }
                    type="button"
                  >
                    <span>{station === 0 ? "A · 普通灶" : "B · ⚡快道灶"}</span>
                    <strong>
                      {ticket()
                        ? `${ticket()!.id}号 · ${(Math.max(0, ticket()!.finish! - state().tick) / 10).toFixed(1)}s`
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
              disabled={!deliveryEnabled() || runnerBusy()}
              onClick={() => props.onAction({ type: "serve", id: ticket().id })}
              type="button"
            >
              🥡 先送 {ticket().id} 号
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
            <img class="rush-vfx-plate" alt="" src={DIORAMA_STILLS.plateBurst} />
          </div>
        )}
      </For>
      <For each={events().filter((pulse) => pulse.type === "lost")}>
        {(pulse) => (
          <div class="rush-error-impact" aria-hidden="true" data-impact-key={pulse.eventId} />
        )}
      </For>
      <Show when={customerMotion() === "upset" && lastError()}>
        {(pulse) => (
          <img
            class="rush-actor rush-actor-customer upset-still"
            alt=""
            aria-hidden="true"
            data-burst-key={pulse().eventId}
            src={DIORAMA_STILLS.customerUpset}
          />
        )}
      </Show>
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
      <Show when={state().tick >= state().duration}>
        <div class="rush-settlement-toast" data-toast-key="settled">
          <strong>午市结束 · {state().score} 分</strong>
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
        {state().tick >= state().duration
          ? `午市收档，总分 ${state().score} 分，准时 ${state().tickets.filter((ticket) => ticket.status === "served" && ticket.onTime).length} 单。`
          : announcement()}
      </div>
    </div>
  );
}
