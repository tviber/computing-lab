/** Interactive 2.5D restaurant stage. All game rules stay in the domain. */
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { Accessor } from "solid-js";
import {
  DELIVERY_TICKS,
  RUSH_DURATION,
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

function clampedPercent(value: number): string {
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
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

/** Three real model scores, with the winner and its runner-up gap named. */
function CustomerMatch(props: { ticket: RushTicket }) {
  const matches = createMemo(() =>
    [...props.ticket.matchScores].sort((left, right) => right.score - left.score),
  );
  const top = () => matches()[0];
  const second = () => matches()[1];
  const cause = () => {
    if (props.ticket.similarity < 0.62) return "谁都不像";
    if (props.ticket.margin < 0.08) return "前两名贴太近";
    return "按规则再确认";
  };
  const risky = () => props.ticket.similarity < 0.62 || props.ticket.margin < 0.08;
  return (
    <Show when={matches().length >= 2}>
      <span class="rush-ai-match" aria-label="AI 与三道菜的匹配度">
        <span class="rush-ai-match-title">
          <b>AI 匹配台</b>
          <em>similarity {clampedPercent(props.ticket.similarity)}</em>
        </span>
        <For each={matches()}>
          {(match, index) => (
            <span
              class={`rush-ai-match-row${index() === 0 ? " is-winner" : ""}`}
              data-dish={match.dish}
            >
              <span>{match.dish}</span>
              <i>
                <b style={{ width: clampedPercent(match.score) }} />
              </i>
              <em>{clampedPercent(match.score)}</em>
            </span>
          )}
        </For>
        <span class="rush-ai-match-gap">
          <b>margin +{clampedPercent(props.ticket.margin)}</b>
          <span>
            领先 {second()?.dish ?? "第二名"}{" "}
            {clampedPercent((top()?.score ?? 0) - (second()?.score ?? 0))}
          </span>
        </span>
        <Show when={props.ticket.needsConfirm || risky()}>
          <span class="rush-ai-match-cause">
            {cause()} · {props.ticket.needsConfirm ? "请顾客再说一遍" : "AI 没叫确认，但这里很可疑"}
          </span>
        </Show>
      </span>
    </Show>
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
  const intakeEnabled = () => actionEnabled() && props.automation?.intake !== "auto";
  const kitchenEnabled = () => actionEnabled() && props.automation?.kitchen === "manual";
  const deliveryEnabled = () => actionEnabled() && props.automation?.delivery === "manual";
  const events = createMemo(() => props.eventPulse());
  const latest = (types: readonly RushEvent["type"][]) =>
    events()
      .filter((pulse) => types.includes(pulse.type))
      .at(-1);
  const lastCook = () => latest(["cook"]);
  const lastError = () => latest(["wrong", "lost"]);
  const lastServe = () => latest(["serve"]);
  const lastCustomerOutcome = () => latest(["served", "lost"]);
  const busy = (station: 0 | 1) =>
    visible().find(
      (ticket) => ticket.station === station && ["cooking", "rework"].includes(ticket.status),
    );
  const selectedQueued = () =>
    visible().find((ticket) => ticket.id === props.selected() && ticket.status === "queued");
  const stoveCards = createMemo(() => [{ station: 0 as const }, { station: 1 as const }]);
  const readyPass = () => visible().find((ticket) => ticket.status === "ready");
  const runnerBusy = () => visible().some((ticket) => ticket.status === "delivering");
  const delivering = () => visible().find((ticket) => ticket.status === "delivering");
  const customerTicket = () =>
    visible().find((ticket) => ["incoming", "confirming"].includes(ticket.status)) ?? visible()[0];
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

  const clerkMotion = (): ActorMotion => {
    if (visible().some((ticket) => ticket.status === "confirming")) return "confirming";
    if (requests().length > 0) return "working";
    return "idle";
  };
  const chefMotion = (): ActorMotion => {
    if (visible().some((ticket) => ticket.status === "rework")) return "rework";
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
      return "全自动营业";
    if (mode.kitchen === "priority") return "AI 接单 · 自动排单";
    if (mode.intake === "auto") return "AI 接单台";
    return null;
  };

  return (
    <div
      class={`rush-diorama is-ready${props.playing() ? " is-playing" : ""}${props.hitstop() ? " is-hitstop" : ""}${events().some((pulse) => pulse.type === "wrong" || pulse.type === "lost") ? " has-error-event" : ""}${props.automation ? " is-automated" : ""}`}
      aria-label="餐馆午高峰舞台"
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
            <b>系统</b>
            {label()}
          </span>
        )}
      </Show>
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
                class={`rush-stage-request${ticket().urgent ? " is-urgent" : ""}${ticket().suspicious ? " is-suspicious" : ""}${ticket().matchScores.length ? " has-match" : ""}${rushSecondsLeft(ticket(), state().tick) <= 4.5 ? " is-critical" : ""}${ticket().status === "confirming" ? " is-confirming" : ""}`}
              >
                <button
                  aria-label={
                    ticket().status === "confirming"
                      ? `${requestLabel(ticket())}，正在人工确认`
                      : `${requestLabel(ticket())}，点击接单`
                  }
                  disabled={!intakeEnabled() || ticket().status !== "incoming"}
                  onClick={() => props.onAction({ type: "intake", id: ticket().id })}
                  type="button"
                >
                  <Show when={ticket().status === "incoming" && shortcut(ticketId) <= 6}>
                    <em class="rush-customer-shortcut">{shortcut(ticketId)}</em>
                  </Show>
                  <small>
                    {ticket().status === "confirming"
                      ? "前台请顾客复述"
                      : props.automation?.intake === "auto" && ticket().matchScores.length
                        ? "AI 接单台"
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
                  <Show
                    when={props.automation?.intake === "auto" && ticket().matchScores.length >= 2}
                  >
                    <CustomerMatch ticket={ticket()} />
                  </Show>
                </button>
                <Show when={ticket().suspicious && ticket().status !== "confirming"}>
                  <button
                    aria-label={`人工确认 ${ticket().id} 号模糊订单，花费 1.2 秒`}
                    class="rush-stage-confirm"
                    disabled={!intakeEnabled()}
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
                    disabled={!intakeEnabled()}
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
        <Show when={clerkMotion() === "confirming"}>
          <span class="rush-clerk-bubble" aria-hidden="true">
            <b>请再说一遍</b>
            <span>核对桌号与菜名</span>
          </span>
        </Show>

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
        <Show when={visible().some((ticket) => ticket.status === "rework")}>
          <span class="rush-chef-rework" aria-hidden="true">
            <b>返工！</b>
            <i>💦</i>
            <i>💦</i>
          </span>
        </Show>

        <Show when={runnerBusy()}>
          <svg
            aria-hidden="true"
            class="rush-runner-path"
            preserveAspectRatio="none"
            viewBox="0 0 1000 520"
          >
            <path d="M 766 397 C 700 432 606 445 518 427 S 428 404 365 424" />
          </svg>
        </Show>
        <ActorRig
          class={`rush-actor-runner${runnerBusy() ? " is-running" : ""}`}
          motion={runnerBusy() ? "running" : "idle"}
          reducedMotion={reducedMotion()}
          role="runner"
          style={`--runner-left:${(63 - runnerTravel() * 36).toFixed(1)}%`}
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
                  class={`rush-burner-wrap${ticket() ? " is-busy" : ""}${selected() && !ticket() ? " is-available" : ""}${flare() ? " has-flare" : ""}${ticket()?.status === "rework" ? " has-rework" : ""}`}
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
                  <Show when={ticket()?.status === "rework"}>
                    <span class="rush-black-smoke" aria-hidden="true" />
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
              disabled={!deliveryEnabled() || runnerBusy()}
              onClick={() => props.onAction({ type: "serve", id: ticket().id })}
              type="button"
            >
              🥡 一键送餐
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
      <For each={events().filter((pulse) => pulse.type === "wrong" || pulse.type === "lost")}>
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
