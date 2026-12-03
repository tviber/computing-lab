/** Interactive 2.5D restaurant stage. All game rules stay in the domain. */
import { Button } from "@ui-sdk/solid/button";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { Accessor } from "solid-js";
import {
  DELIVERY_TICKS,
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
import { Icon } from "../../../shared/ui/Icon";
import "./rushDiorama.css";

function ticketDeadline(ticket: RushTicket) {
  return rushDeadline(ticket);
}

function eventTextFor(pulse: RushEvent) {
  const { type } = pulse;
  if (type === "served")
    return pulse.onTime
      ? `+${pulse.points ?? 0} 分 · 连击 ×${pulse.combo ?? 0} · ${pulse.urgent ? "加急准时" : "准时送达"}`
      : `晚送 +${pulse.points ?? 0} 分 · 连击中断`;
  if (type === "ready") return "菜好了，点小票送餐";
  if (type === "lost") return "等太久，客人走了";
  if (type === "cook") return "下锅了";
  if (type === "serve") return "跑堂送餐中";
  if (type === "reserve") return "B 灶先留着，给后面的快菜";
  if (type === "arrive") return "新订单来了";
  return "";
}

function StageFeedback(props: { event: RushEvent; manualDelivery: boolean }) {
  const event = () => props.event;
  const isDelivery = () => event().type === "served";
  const onTime = () => Boolean(event().onTime);
  const message = () =>
    event().type === "ready" && !props.manualDelivery ? "出锅，等待跑堂" : eventTextFor(event());

  return (
    <div
      aria-hidden="true"
      class={`rush-stage-toast rush-stage-toast--${event().type}`}
      data-toast-key={event().eventId}
      data-outcome={isDelivery() ? (onTime() ? "on-time" : "late") : undefined}
      data-urgent={isDelivery() && onTime() && event().urgent ? "true" : undefined}
    >
      <Show
        when={isDelivery()}
        fallback={
          <>
            <Icon name={event().type === "lost" ? "x" : "check"} size={14} />
            <span>{message()}</span>
          </>
        }
      >
        <span class="rush-toast-icon">
          <Icon name={onTime() ? "check" : "warning"} size={16} />
        </span>
        <div class="rush-toast-points">
          <strong>+{event().points ?? 0}</strong>
          <span> 分</span>
        </div>
        <div class="rush-toast-meta">
          <Show when={onTime()} fallback={<span>连击中断</span>}>
            <strong>×{event().combo ?? 0}</strong>
            <span>连击</span>
          </Show>
        </div>
        <span class="rush-toast-result">
          {onTime() ? (event().urgent ? "加急准时" : "准时送达") : "晚送"}
        </span>
      </Show>
    </div>
  );
}

/** Four layered frame images keep swaps local and avoid source flicker. */
function ActorRig(props: {
  role: DioramaRole;
  frameRole?: DioramaRole;
  motion: ActorMotion;
  tick: number;
  reducedMotion: boolean;
  class?: string;
  style?: string;
  label?: string;
}) {
  const frameRole = () => props.frameRole ?? props.role;
  const frame = () => actorFrame(frameRole(), props.motion, props.tick, props.reducedMotion);
  const frames = () => DIORAMA_FRAMES[frameRole()];
  return (
    <span
      aria-hidden="true"
      class={`rush-actor rush-frame-rig${props.class ? ` ${props.class}` : ""}`}
      data-frame={frame()}
      data-motion={props.motion}
      data-role={frameRole()}
      style={props.style}
    >
      <For each={[...frames()]}>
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
  /** Challenge scenes keep three recognisable tables alongside the same simulation. */
  challengeOnly?: boolean;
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
  const settled = () => state().tick >= state().duration;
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
  const [showAllTickets, setShowAllTickets] = createSignal(false);
  const rackLimit = 6;
  const visibleRack = () => (showAllTickets() ? rack() : rack().slice(0, rackLimit));
  const overflowTickets = () => Math.max(0, rack().length - rackLimit);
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
  const lastCustomerOutcome = () => latest(["served", "lost"]);
  const savedAtLastSecond = () => {
    const pulse = latest(["served"]);
    const ticket = state().tickets.find((item) => item.id === pulse?.ticketId);
    return pulse?.onTime && ticket && rushDeadline(ticket) - pulse.tick <= 10 ? ticket : null;
  };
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
  const tableTickets = createMemo(() =>
    [0, 1, 2].map((table) => {
      const candidates = state().tickets.filter(
        (ticket) => (ticket.id - 1) % 3 === table && ticket.arrival <= state().tick,
      );
      const active = candidates.find((ticket) => !["lost", "served"].includes(ticket.status));
      const recent = [...candidates].reverse().find((ticket) => {
        const outcomeTick =
          ticket.deliveredAt ??
          [...state().events]
            .reverse()
            .find((event) => event.ticketId === ticket.id && event.type === "lost")?.tick;
        return (
          outcomeTick !== undefined && outcomeTick !== null && state().tick - outcomeTick <= 30
        );
      });
      // Keep the outcome visible briefly before seating the next waiting ticket.
      return { table: table + 1, ticket: recent ?? active };
    }),
  );
  const tableMotion = (ticket: RushTicket): ActorMotion => {
    if (ticket.status === "served") return "happy";
    if (ticket.status === "lost") return "furious";
    if (rushPatience(ticket, state().tick) < 0.25) return "furious";
    if (rushPatience(ticket, state().tick) < 0.5) return "worried";
    return "waiting";
  };
  const showNotice = (pulse: RushEvent) =>
    pulse.type === "ready"
      ? visible().some((ticket) => ticket.id === pulse.ticketId && ticket.status === "ready")
      : pulse.type === "lost" || pulse.type === "reserve";
  const toastEvents = () => {
    if (settled()) return [];
    return [events().filter(showNotice).at(-1), latest(["served"])].filter(
      (pulse): pulse is RushEvent => pulse !== undefined,
    );
  };
  const activityCount = (statuses: string[]) =>
    visible().filter((ticket) => statuses.includes(ticket.status)).length;
  const announcement = () => {
    const pulse = events()
      .filter(
        (item) =>
          item.type === "served" ||
          (showNotice(item) && (item.type !== "ready" || props.automation?.delivery === "manual")),
      )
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
  const blockedStoves = () =>
    (busy(0)?.cook ?? 0) >= 75 && (busy(1)?.cook ?? 0) >= 75 && activityCount(["queued"]) > 0;
  const pressure = () => activityCount(["queued"]) >= 4 || blockedStoves();
  const blockedFastTicket = () =>
    blockedStoves()
      ? visible().find(
          (ticket) => ticket.status === "queued" && (ticket.urgent || ticket.cook <= 30),
        )
      : undefined;
  const lowPatience = (ticket: RushTicket) => rushPatience(ticket, state().tick) < 0.25;
  const riskReason = (ticket: RushTicket) => {
    if (ticket.status === "ready") return "菜已出锅，等待跑堂送达";
    if (ticket.status === "delivering") return "跑堂正在送往这桌";
    if (ticket.status === "cooking") return "还在锅里，顾客继续等待";
    return blockedFastTicket()?.id === ticket.id
      ? "双灶正在煮面，快菜没有空灶"
      : "还没下锅，先检查排单顺序";
  };
  const furious = () => {
    const ticket = customerTicket();
    return ticket ? rushPatience(ticket, state().tick) < 0.25 : false;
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
      class={`rush-diorama is-ready${props.challengeOnly ? " is-challenge" : ""}${props.playing() ? " is-playing" : ""}${props.hitstop() ? " is-hitstop" : ""}${events().some((pulse) => pulse.type === "lost") ? " has-error-event" : ""}${props.automation ? " is-automated" : ""}`}
      aria-label="餐馆营业舞台"
      data-pressure={String(pressure())}
      data-blocked={String(blockedStoves())}
      data-reduced-motion={String(reducedMotion())}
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
      <div class="rush-diorama-counts" aria-label="厨房状态">
        <span data-phase="queued">
          待做 <b>{activityCount(["queued"])}</b>
        </span>
        <span data-phase="cooking">
          锅中 <b>{activityCount(["cooking"])}</b>
        </span>
        <span data-phase="ready">
          成品 <b>{activityCount(["ready"])}</b>
        </span>
      </div>
      <Show when={pressure()}>
        <div class={`rush-pressure-alert${blockedStoves() ? " is-blocked" : ""}`} role="status">
          <Icon name="warning" size={14} />
          <span>
            {blockedFastTicket()
              ? `双灶慢菜占用 · ${blockedFastTicket()!.id}号快菜受阻`
              : activityCount(["queued"]) >= 4
                ? `队列积压 ${activityCount(["queued"])} 单`
                : "双灶慢菜占用 · 快菜受阻"}
          </span>
        </div>
      </Show>
      <Show when={savedAtLastSecond()}>
        {(ticket) => (
          <div class="rush-rescue-feedback" role="status">
            <Icon name="check" size={16} />
            <span>极限救单 · {ticket().id}号桌赶上了！</span>
          </div>
        )}
      </Show>
      <div class="rush-zone-tags" aria-hidden="true">
        <span data-zone="kitchen">厨房 · 双灶</span>
        <span data-zone="pass">出餐口 · 跑堂</span>
        <span data-zone="dining">顾客桌</span>
      </div>

      <Show when={nextWave()}>
        {(ticket) => (
          <div class="rush-wave-preview" aria-label="下一张小票">
            <div class="rush-wave-heading">
              <span>下一单</span>
              <b>{Math.max(0, (ticket().arrival - state().tick) / 10).toFixed(1)}s 后</b>
            </div>
            <strong>
              <Show when={ticket().urgent}>
                <span class="rush-wave-urgent">
                  <Icon name="warning" size={12} />
                  加急
                </span>
              </Show>
              {ticket().dish}
            </strong>
            <span class="rush-wave-cook">要煮 {ticket().cook / 10} 秒</span>
          </div>
        )}
      </Show>

      <div
        class={`rush-ticket-rack${rack().length === 0 ? " is-empty" : ""}`}
        aria-label="厨房小票"
        data-visible-ticket-count={visibleRack().length}
        data-total-ticket-count={rack().length}
        role="group"
      >
        <For each={visibleRack()}>
          {(ticketId) => {
            const ticket = () => state().tickets.find((item) => item.id === ticketId)!;
            const selected = () => props.selected() === ticketId;
            return (
              <div
                class={`rush-stage-ticket-wrap${ticket().status === "ready" ? " has-ready" : ""}${selected() ? " has-selected" : ""}`}
              >
                <Button
                  aria-pressed={
                    ticket().status === "queued" ? (selected() ? "true" : "false") : undefined
                  }
                  aria-label={`${ticket().urgent ? "加急" : "普通"}小票 ${ticket().id} 号 ${ticket().dish}，${ticket().status === "ready" ? (runnerBusy() ? "成品待跑堂回位" : "点此出餐") : `要煮 ${ticket().cook / 10} 秒，还有 ${rushSecondsLeft(ticket(), state().tick).toFixed(0)} 秒离席`}`}
                  data-ticket-id={ticket().id}
                  data-phase={ticket().status}
                  class={`rush-stage-ticket${ticket().urgent ? " is-urgent" : ""}${lowPatience(ticket()) ? " is-critical" : ""}${ticket().status === "ready" ? " is-ready" : ""}${selected() ? " is-selected" : ""}`}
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
                  <small>
                    <Show when={ticket().urgent}>
                      <Icon name="warning" size={11} />
                    </Show>
                    {ticket().status === "ready"
                      ? runnerBusy()
                        ? "成品 · 等跑堂回来"
                        : "成品 · 点我送餐"
                      : `${ticket().urgent ? "加急" : "厨房小票"} · ${ticket().id}号`}
                  </small>
                  <strong>{ticket().dish}</strong>
                  <span class="rush-ticket-patience" aria-hidden="true">
                    <i style={{ transform: `scaleX(${rushPatience(ticket(), state().tick)})` }} />
                  </span>
                  <span>
                    {lowPatience(ticket()) && <Icon name="warning" size={10} />}
                    {ticket().status === "ready"
                      ? rushSecondsLeft(ticket(), state().tick) > 0
                        ? `${ticket().id}号桌 · 还剩 ${rushSecondsLeft(ticket(), state().tick).toFixed(1)}s`
                        : "晚送也有 +60 分"
                      : `要煮 ${ticket().cook / 10}s · ${rushSecondsLeft(ticket(), state().tick).toFixed(1)}s 离席`}
                  </span>
                </Button>
              </div>
            );
          }}
        </For>
        <Show when={overflowTickets() > 0}>
          <Button
            aria-expanded={showAllTickets() ? "true" : "false"}
            class="rush-ticket-overflow"
            onClick={() => setShowAllTickets((shown) => !shown)}
            type="button"
          >
            {showAllTickets() ? "收起小票" : `还有 ${overflowTickets()} 张`}
          </Button>
        </Show>
      </div>
      <Show when={selectedQueued()}>
        {(ticket) => (
          <div class="rush-selection-hint" role="status">
            <Icon name="arrow-right" size={14} />
            <span>
              已选 {ticket().id} 号{ticket().dish}，点空闲灶下锅
            </span>
          </div>
        )}
      </Show>

      <div class={`rush-stage-scene${lastError() ? " has-error-event" : ""}`}>
        <img class="rush-room-base" alt="" aria-hidden="true" src={DIORAMA_STILLS.room} />

        <ActorRig
          class={`rush-actor-clerk is-${clerkMotion()}`}
          motion={clerkMotion()}
          reducedMotion={reducedMotion()}
          role="clerk"
          tick={state().tick}
        />
        <Show when={props.challengeOnly && delivering()}>
          {(ticket) => (
            <span
              class="rush-delivery-token"
              aria-label={`送往${((ticket().id - 1) % 3) + 1}号桌，订单${ticket().id}号`}
            >
              {ticket().id}号单 → {((ticket().id - 1) % 3) + 1}桌
            </span>
          )}
        </Show>
        <ActorRig
          class={`rush-actor-chef is-${chefMotion()}${lastCook() ? " has-chef-burst" : ""}`}
          frameRole={pressure() ? "chef-panic" : "chef"}
          motion={pressure() ? "panic" : chefMotion()}
          reducedMotion={reducedMotion()}
          role="chef"
          tick={state().tick}
        />
        <ActorRig
          class={`rush-actor-runner${runnerBusy() ? " is-running" : ""}`}
          frameRole={runnerBusy() && delivering()?.urgent ? "runner-sprint" : "runner"}
          motion={runnerBusy() ? (delivering()?.urgent ? "sprint" : "running") : "idle"}
          reducedMotion={reducedMotion()}
          role="runner"
          style={`--runner-left:${(71 + runnerTravel() * 11).toFixed(1)}%;--runner-bottom:${(14 + runnerTravel() * 17).toFixed(1)}%`}
          tick={state().tick}
        />

        <Show when={!props.challengeOnly}>
          <ActorRig
            class={`rush-actor-customer is-${furious() ? "furious" : customerMotion()}`}
            frameRole={furious() ? "customer-furious" : "customer"}
            motion={furious() ? "furious" : (customerMotion() ?? "waiting")}
            reducedMotion={reducedMotion()}
            role="customer"
            tick={state().tick}
          />
          <Show when={customerMotion() === "happy"}>
            <span class="rush-customer-bubble is-happy" aria-hidden="true">
              <b>好吃！</b>
              <Icon name="check" size={16} />
            </span>
          </Show>
          <Show when={customerMotion() === "upset"}>
            <span class="rush-customer-bubble is-upset" aria-hidden="true">
              <b>等太久了</b>
              <span>我先走了</span>
            </span>
          </Show>
          <Show when={furious()}>
            <span class="rush-customer-bubble is-furious" aria-hidden="true">
              <b>快饿坏了！</b>
              <span>{customerTicket() ? riskReason(customerTicket()!) : "这桌快要离席"}</span>
            </span>
          </Show>
          <Show when={!furious() && customerMotion() === "worried"}>
            <span class="rush-customer-bubble is-worried" aria-hidden="true">
              <b>还要多久？</b>
              <span>顾客在看表</span>
            </span>
          </Show>
        </Show>
        <Show when={props.challengeOnly}>
          <div class="rush-customer-tables" aria-label="顾客桌位">
            <For each={tableTickets()}>
              {({ table, ticket }) => (
                <div
                  class={`rush-customer-table${ticket?.status === "lost" ? " is-lost" : ""}${ticket?.status === "served" ? (ticket.onTime ? " is-served" : " is-late") : ""}${ticket && !["served", "lost"].includes(ticket.status) && lowPatience(ticket) ? " is-critical" : ""}`}
                  data-table={table}
                  data-order-id={ticket?.id}
                >
                  <Show
                    when={ticket}
                    fallback={<span class="rush-table-empty">{table}号桌 · 空位</span>}
                  >
                    {(order) => (
                      <>
                        <ActorRig
                          class="rush-table-actor"
                          role="customer"
                          frameRole={
                            tableMotion(order()) === "furious" ? "customer-furious" : "customer"
                          }
                          motion={tableMotion(order())}
                          reducedMotion={reducedMotion()}
                          tick={state().tick}
                        />
                        <div class="rush-table-label">
                          <strong>
                            {table}桌 · {order().id}号单
                          </strong>
                          <span>
                            {order().status === "lost"
                              ? "等太久，已离席"
                              : order().status === "served"
                                ? order().onTime
                                  ? "准时送到，谢谢！"
                                  : "菜送晚了"
                                : `${order().dish}${order().urgent ? " · 加急" : ""}`}
                          </span>
                          <Show
                            when={
                              !["served", "lost"].includes(order().status) && lowPatience(order())
                            }
                          >
                            <span class="rush-table-cause">
                              <Icon name="warning" size={10} />
                              <span>耐心不足</span>
                              <span class="rush-table-cause-detail">{riskReason(order())}</span>
                            </span>
                          </Show>
                          <span
                            class="rush-table-patience"
                            aria-label={`耐心剩余${Math.round(rushPatience(order(), state().tick) * 100)}%`}
                          >
                            <i
                              style={{
                                transform: `scaleX(${rushPatience(order(), state().tick)})`,
                              }}
                            />
                          </span>
                        </div>
                      </>
                    )}
                  </Show>
                </div>
              )}
            </For>
          </div>
        </Show>

        <div class="rush-stove-hotspots" aria-label="两口灶">
          <For each={stoveCards()}>
            {({ station }) => {
              const ticket = () => busy(station);
              const selected = () => selectedQueued();
              return (
                <div
                  class={`rush-burner-wrap${ticket() ? " is-busy" : ""}${selected() && !ticket() ? " is-available" : ""}${blockedFastTicket() ? " is-blocking" : ""}`}
                >
                  <Show when={ticket()}>
                    <ActorRig
                      class="rush-wok-frames"
                      motion={pressure() && ticket()!.cook >= 75 ? "overheat" : "cooking"}
                      frameRole={pressure() && ticket()!.cook >= 75 ? "wok-overheat" : "wok"}
                      reducedMotion={reducedMotion()}
                      role="wok"
                      tick={state().tick}
                    />
                  </Show>
                  <span
                    class={`rush-burner-light${ticket() ? " is-cooking" : ""}`}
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
                    <span>{station === 0 ? "A · 普通灶" : "B · 快道灶"}</span>
                    <strong>
                      {ticket()
                        ? `${ticket()!.dish} · ${(Math.max(0, ticket()!.finish! - state().tick) / 10).toFixed(1)}s`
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
        <span>成品出餐口</span>
        <strong>
          {readyPass()
            ? `菜好了 · ${readyPass()!.id}号 · 点下方送餐`
            : runnerBusy()
              ? "跑堂送餐中"
              : "还没出菜"}
        </strong>
        <Show when={readyPass()}>
          {(ticket) => (
            <Button
              aria-label={`出餐口送出 ${ticket().id} 号 ${ticket().dish}`}
              class="rush-pass-send"
              disabled={!deliveryEnabled() || runnerBusy()}
              onClick={() => props.onAction({ type: "serve", id: ticket().id })}
              type="button"
            >
              <Icon name="arrow-right" size={14} />送 {ticket().id} 号桌
            </Button>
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
      <Show when={!props.challengeOnly && customerMotion() === "upset" && lastError()}>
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
          <StageFeedback event={pulse} manualDelivery={props.automation?.delivery === "manual"} />
        )}
      </For>
      <Show when={settled()}>
        <div class="rush-settlement-toast" data-toast-key="settled">
          <div class="rush-settlement-toast-heading">
            <span>午市结束</span>
            <strong>{state().score.toLocaleString()} 分</strong>
          </div>
          <dl class="rush-settlement-toast-stats">
            <div>
              <dt>准时</dt>
              <dd>
                {
                  state().tickets.filter((ticket) => ticket.status === "served" && ticket.onTime)
                    .length
                }
              </dd>
            </div>
            <div>
              <dt>晚送</dt>
              <dd>
                {
                  state().tickets.filter((ticket) => ticket.status === "served" && !ticket.onTime)
                    .length
                }
              </dd>
            </div>
            <div>
              <dt>离席</dt>
              <dd>{state().tickets.filter((ticket) => ticket.status === "lost").length}</dd>
            </div>
          </dl>
        </div>
      </Show>
      <div class="sr-only" aria-live="polite" aria-atomic="true">
        {settled()
          ? `午市收档，总分 ${state().score} 分，准时 ${state().tickets.filter((ticket) => ticket.status === "served" && ticket.onTime).length} 单。`
          : announcement()}
      </div>
    </div>
  );
}
