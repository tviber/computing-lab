import { Button } from "@ui-sdk/solid/button";
import { createEffect, createMemo, createSignal, onCleanup, onSettled, Show } from "solid-js";
import type { ManualShiftAction } from "../domain/protocol.ts";
import {
  advanceRush,
  automateRush,
  createRushState,
  createRushStateFromOrders,
  RUSH_DURATION,
  RUSH_TICK_MS,
  rushActionableTickets,
  rushPhase,
  rushReport,
  type RushAction,
  type RushAutomation,
  type RushEvent,
  type RushOrderSeed,
  type RushReport,
  type RushState,
} from "../domain/rushGame";
import { RushDiorama } from "./RushDiorama";
import "./rushGame.css";
import "./rushStageChrome.css";

const STAGE_COPY = {
  1: {
    eyebrow: "第 1 关 · 纯手动",
    title: "小满餐馆 · 午市开火",
    blurb: "一位前台、两口灶、一个跑堂。先轻松跑熟接单、下锅、送餐。",
    start: "开门！我来接单",
    paused: "本关没有代码，也没有选择题。点顾客接单，点小票直接下锅，成品从出餐口送走。",
  },
  2: {
    eyebrow: "第 2 关 · AI 接单台",
    title: "小满餐馆 · AI 接单台试营业",
    blurb: "先看三道菜匹配条，再用 need_confirm 接管前台；厨房仍由你掌勺。",
    start: "开门，让 AI 接单",
    paused: "每位顾客会停留一会儿，先看清 similarity 与 margin 再开门。",
  },
  3: {
    eyebrow: "第 3 关 · 自动排单机",
    title: "小满餐馆 · 自动排单接管灶台",
    blurb: "前台 AI 自动运转，你的 priority 决定下一张票进哪口灶。",
    start: "开门，让 priority 排单",
    paused: "观察每一拍哪张票先下锅；成品仍由你从出餐口送走。",
  },
  4: {
    eyebrow: "第 4 关 · 全自动",
    title: "小满餐馆 · 晚餐高峰自动运转",
    blurb: "接单、排单、出餐全部交给你的规则。开店后只需观察、倍速和复盘。",
    start: "开店，全自动运行",
    paused: "全自动模式无需点击。用 1x / 2x、暂停和事件气泡定位翻车原因。",
  },
  5: {
    eyebrow: "第 5 关 · 打烊复盘",
    title: "小满餐馆 · 打烊后的补偿台",
    blurb: "自动晚市结束后，按实际超时与漏单设计补偿规则。",
    start: "重放晚市并结算",
    paused: "舞台保留这一轮的实际结果；右侧补偿规则直接对应真实超时单。",
  },
} as const;

export type RushStageAutomation = RushAutomation & {
  priority: readonly number[] | null;
};

function useRushSound() {
  let audio: AudioContext | undefined;
  const oscillators = new Set<OscillatorNode>();
  const [muted, setMuted] = createSignal(false);
  return {
    muted,
    toggle: () => setMuted((value) => !value),
    play(type: string) {
      if (muted()) return;
      try {
        audio ??= new AudioContext();
        if (audio.state === "suspended") void audio.resume();
        const now = audio.currentTime;
        const oscillator = audio.createOscillator();
        oscillators.add(oscillator);
        const gain = audio.createGain();
        const notes: Record<string, [number, number, OscillatorType]> = {
          intake: [740, 0.095, "sine"],
          confirm: [620, 0.09, "triangle"],
          confirmed: [980, 0.12, "sine"],
          cook: [185, 0.2, "sawtooth"],
          serve: [920, 0.1, "triangle"],
          served: [1040, 0.18, "sine"],
          wrong: [150, 0.24, "square"],
          lost: [115, 0.34, "triangle"],
          phase: [560, 0.16, "sine"],
        };
        const [frequency, duration, wave] = notes[type] ?? [440, 0.08, "sine"];
        oscillator.type = wave;
        oscillator.frequency.setValueAtTime(frequency, now);
        if (type === "served" || type === "confirmed")
          oscillator.frequency.exponentialRampToValueAtTime(frequency * 1.45, now + duration);
        if (type === "wrong" || type === "lost")
          oscillator.frequency.exponentialRampToValueAtTime(70, now + duration);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.13, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        oscillator.connect(gain);
        gain.connect(audio.destination);
        oscillator.onended = () => {
          oscillators.delete(oscillator);
          oscillator.disconnect();
          gain.disconnect();
        };
        oscillator.start(now);
        oscillator.stop(now + duration);
      } catch {
        // Audio is optional; visible game state remains authoritative.
      }
    },
    dispose() {
      for (const oscillator of oscillators) {
        try {
          oscillator.stop();
        } catch {
          // Already stopped.
        }
        oscillator.disconnect();
      }
      oscillators.clear();
      void audio?.close().catch(() => {});
    },
  };
}

function findLiveEvent(events: RushEvent[], id: number) {
  return [...events].reverse().find((event) => event.ticketId === id);
}

function actionAllowed(action: RushAction, automation: RushStageAutomation) {
  if (action.type === "step") return false;
  if (automation.intake === "auto" && (action.type === "intake" || action.type === "confirm"))
    return false;
  if (automation.kitchen !== "manual" && action.type === "cook") return false;
  if (automation.delivery === "auto" && action.type === "serve") return false;
  return true;
}

export function RushGame(props: {
  stage: 1 | 2 | 3 | 4 | 5;
  automation: RushStageAutomation;
  seeds?: readonly RushOrderSeed[];
  ready?: boolean;
  waitingNote?: string;
  onRunComplete?: (actions: ManualShiftAction[], report: RushReport, state: RushState) => void;
}) {
  const copy = () => STAGE_COPY[props.stage];
  const [state, setState] = createSignal(createRushState());
  const [playing, setPlaying] = createSignal(false);
  const [started, setStarted] = createSignal(false);
  const [selected, setSelected] = createSignal<number | null>(null);
  const [note, setNote] = createSignal<string>(copy().paused);
  const [juice, setJuice] = createSignal<RushEvent[]>([]);
  const [hitstop, setHitstop] = createSignal(false);
  const [speed, setSpeed] = createSignal<1 | 2>(1);
  const [actions, setActions] = createSignal<ManualShiftAction[]>([]);
  const [completed, setCompleted] = createSignal(false);
  const [rushResult, setRushResult] = createSignal<RushReport | null>(null);
  const juiceTimers = new Map<number, number>();
  let hitstopTimer: number | undefined;
  const sound = useRushSound();

  const ended = () => state().tick >= RUSH_DURATION;
  const served = () =>
    state().tickets.filter((ticket) => ticket.status === "served" && ticket.onTime).length;
  const lost = () => state().tickets.filter((ticket) => ticket.status === "lost").length;
  const active = createMemo(() =>
    state().tickets.filter(
      (ticket) => ticket.arrival <= state().tick && !["served", "lost"].includes(ticket.status),
    ),
  );
  const freeStations = () =>
    [0, 1].filter(
      (station) =>
        !active().some(
          (ticket) => ["cooking", "rework"].includes(ticket.status) && ticket.station === station,
        ),
    );
  const phase = () => rushPhase(state().tick);
  const visibleControls = createMemo(() =>
    rushActionableTickets(state()).map((ticket) => ticket.id),
  );
  const ready = () => props.ready ?? true;
  const automatic = () => props.stage === 4 || props.stage === 5;
  const manualKitchen = () => !automatic() && props.automation.kitchen === "manual";

  const flashEvents = (gameEvents: RushEvent[]) => {
    const visibleEvents = gameEvents.filter((gameEvent) =>
      [
        "intake",
        "confirm",
        "confirmed",
        "cook",
        "ready",
        "serve",
        "served",
        "wrong",
        "lost",
      ].includes(gameEvent.type),
    );
    if (!visibleEvents.length) return;
    setJuice((current) => [...current, ...visibleEvents]);
    for (const gameEvent of visibleEvents) {
      window.clearTimeout(juiceTimers.get(gameEvent.eventId));
      const timer = window.setTimeout(() => {
        juiceTimers.delete(gameEvent.eventId);
        setJuice((current) => current.filter((item) => item.eventId !== gameEvent.eventId));
      }, 1250);
      juiceTimers.set(gameEvent.eventId, timer);
    }
  };

  const clearJuice = () => {
    for (const timer of juiceTimers.values()) window.clearTimeout(timer);
    juiceTimers.clear();
    window.clearTimeout(hitstopTimer);
    setJuice([]);
    setHitstop(false);
  };

  onCleanup(clearJuice);
  onCleanup(sound.dispose);

  const newState = () =>
    props.seeds && props.seeds.length > 0
      ? createRushStateFromOrders(props.seeds)
      : createRushState();

  const settle = (finalState: RushState) => {
    if (completed()) return;
    setCompleted(true);
    setPlaying(false);
    const report = rushReport(finalState);
    setRushResult(report);
    props.onRunComplete?.(actions(), report, finalState);
    setNote(
      `打烊！准时 ${report.onTime} 单 · 晚送 ${report.late} 单 · 离席 ${report.lost} 位 · 错单 ${report.mistakes} · 最长连击 ×${report.bestCombo}。`,
    );
  };

  const start = () => {
    if (!ready() || (props.stage === 5 && !props.ready)) {
      setNote(props.waitingNote ?? "先在右侧把规则运行一次，再接上舞台。");
      return;
    }
    clearJuice();
    setState(newState());
    setActions([]);
    setStarted(true);
    setSelected(null);
    setPlaying(true);
    setCompleted(false);
    setRushResult(null);
    setSpeed(1);
    setNote(
      props.stage === 1
        ? "点顾客接单；点厨房小票会直接送进空灶，成品从出餐口一键送出。"
        : props.stage === 2
          ? "AI 正在前台比对三道菜；厨房仍由你掌勺。"
          : props.stage === 3
            ? "priority 每拍自动挑票下锅；你负责把成品送走。"
            : "全自动营业中；不需要点击，观察规则如何扛过高峰。",
    );
  };

  createEffect(
    () => [playing(), speed(), props.automation, props.seeds, props.stage] as const,
    () => {
      if (!playing()) return;
      const timer = window.setInterval(() => {
        const before = state();
        let working = before;
        if (
          props.automation.intake !== "manual" ||
          props.automation.kitchen !== "manual" ||
          props.automation.delivery !== "manual"
        ) {
          working = automateRush(before, props.automation, props.automation.priority);
        }
        const after = advanceRush(working, { type: "step" });
        const added = after.events.filter((event) => event.eventId > before.eventId);
        flashEvents(added);
        for (const gameEvent of added) {
          if (
            (gameEvent.type === "wrong" || gameEvent.type === "lost") &&
            selected() === gameEvent.ticketId
          )
            setSelected(null);
          if (gameEvent.type === "served") {
            setHitstop(true);
            window.clearTimeout(hitstopTimer);
            hitstopTimer = window.setTimeout(() => setHitstop(false), 110);
          }
          if (
            ["wrong", "lost", "served", "confirm", "confirmed", "cook", "ready"].includes(
              gameEvent.type,
            )
          )
            sound.play(gameEvent.type);
        }
        if (rushPhase(before.tick) !== rushPhase(after.tick)) {
          setNote(
            rushPhase(after.tick) === "warmup"
              ? "开场热身：熟悉两口灶，先把前几单轻松送走。"
              : rushPhase(after.tick) === "peak"
                ? "高峰到了！注意力放到最等不起的那张票。"
                : "最后冲刺：不再进新客，清空厨房，把熟客送走！",
          );
          sound.play("phase");
        }
        setState(after);
        if (after.tick >= RUSH_DURATION) settle(after);
      }, RUSH_TICK_MS / speed());
      return () => window.clearInterval(timer);
    },
  );

  onSettled(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") setPlaying(false);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  const record = (action: RushAction) => {
    if (action.type === "step") return;
    const at = state().tick;
    setActions((current) => [...current, { ...action, at } as ManualShiftAction]);
  };

  const act = (action: RushAction) => {
    if (!playing() || ended() || !actionAllowed(action, props.automation)) return;
    const before = state();
    const after = advanceRush(before, action);
    if (after === before) {
      if (action.type === "cook") setNote("这口灶还没空，先派到另一口，或等锅里的菜出锅。");
      else if (action.type === "serve") setNote("跑堂还在送餐，等他回到出餐口再端下一盘。");
      else if (action.type === "confirm") setNote("确认台正处理另一张小票，等前台空下来再核实。");
      else setNote("这一单现在还不能接，先看看顾客是否已经到店。");
      return;
    }
    record(action);
    setState(after);
    const event =
      action.type === "intake" || action.type === "confirm"
        ? findLiveEvent(after.events, action.id)
        : after.eventId !== before.eventId
          ? after.events.find((item) => item.eventId === after.eventId)
          : undefined;
    if (event) flashEvents([event]);
    if (action.type === "intake" || action.type === "confirm") {
      setSelected(action.id);
      setNote(
        action.type === "confirm"
          ? "前台人工确认中……1.2 秒后进厨房。"
          : "小票接好了！点小票可直接送进空灶。",
      );
      sound.play(action.type === "confirm" ? "confirm" : "intake");
    } else if (action.type === "cook") {
      setSelected(null);
      setNote("滋啦！两口灶并行，别忘了盯着出餐口。");
      sound.play("cook");
    } else if (action.type === "serve") {
      setSelected(null);
      setNote("跑堂出发！准时送达会给连击与加急奖励。");
      sound.play("serve");
    }
  };

  const onSelect = (id: number) => {
    const ticket = state().tickets.find((item) => item.id === id);
    if (!ticket) return;
    if (ticket.status === "ready") {
      act({ type: "serve", id });
      return;
    }
    if (ticket.status === "queued" && manualKitchen() && freeStations().length > 0) {
      const station = freeStations()[0] as 0 | 1;
      act({ type: "cook", id, station });
      return;
    }
    setSelected(id);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!playing() || automatic() || event.repeat || event.altKey || event.ctrlKey || event.metaKey)
      return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])"))
    )
      return;
    const key = event.key.toLowerCase();
    if (key === "p" || key === "escape") {
      event.preventDefault();
      setPlaying(false);
      return;
    }
    if (key === " ") {
      if (target instanceof HTMLElement && target.closest("button")) return;
      event.preventDefault();
    }
    if (key >= "1" && key <= "6") {
      const ticketId = visibleControls()[Number(key) - 1];
      const ticket = state().tickets.find((item) => item.id === ticketId);
      if (!ticket) return;
      if (ticket.status === "incoming") act({ type: "intake", id: ticket.id });
      else if (ticket.status === "queued" || ticket.status === "ready") setSelected(ticket.id);
      return;
    }
    const ticket = state().tickets.find((item) => item.id === selected());
    if (!ticket) return;
    if ((key === "q" || key === "w") && ticket.status === "queued") {
      const station = key === "q" ? 0 : 1;
      if (freeStations().includes(station))
        act({ type: "cook", id: ticket.id, station: station as 0 | 1 });
    } else if (key === "c" && ["incoming", "queued"].includes(ticket.status)) {
      act({ type: "confirm", id: ticket.id });
    } else if (key === " " && ticket.status === "ready") {
      act({ type: "serve", id: ticket.id });
    }
  };

  onSettled(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const settlementCounts = () => ({
    served: state().tickets.filter((ticket) => ticket.status === "served" && ticket.onTime).length,
    delivered: state().tickets.filter((ticket) => ticket.status === "served").length,
    late: state().tickets.filter((ticket) => ticket.status === "served" && !ticket.onTime).length,
    lost: state().tickets.filter((ticket) => ticket.status === "lost").length,
  });
  const progressLabel = () =>
    phase() === "warmup"
      ? "01 / 热身"
      : phase() === "peak"
        ? "02 / 午高峰"
        : phase() === "sprint"
          ? "03 / 最后冲刺"
          : "打烊";
  const stageHint = () =>
    props.stage === 1
      ? "点顾客 → 点小票直达空灶 → 点大片出餐口"
      : props.stage === 2
        ? "AI 看三道菜：最高条 similarity，第一二名差距 margin"
        : props.stage === 3
          ? "priority 自动排单，你负责出餐"
          : props.stage === 4
            ? "全自动运行 · 可暂停/倍速/复盘"
            : "按真实超时单设计补偿";

  return (
    <section aria-label="午高峰生存挑战" class={`rush-game rush-game--stage-${props.stage}`}>
      <header class="rush-header">
        <div class="rush-header-copy">
          <p class="eyebrow">{copy().eyebrow}</p>
          <h2>{copy().title}</h2>
          <p>{copy().blurb}</p>
        </div>
        <div class="rush-score" aria-label="本局计分">
          <strong>{(((RUSH_DURATION - state().tick) * RUSH_TICK_MS) / 1000).toFixed(1)}s</strong>
          <span>
            {state().score.toLocaleString()} 分 · 连击 ×{state().combo}
          </span>
          <span>
            🥡 准时 {served()} · 离席 {lost()}
          </span>
        </div>
      </header>
      <div class={`rush-phase rush-phase--${phase()}`} aria-live="off">
        <span>{progressLabel()}</span>
        <i style={{ transform: `scaleX(${state().tick / RUSH_DURATION})` }} />
        <span>{stageHint()}</span>
      </div>
      <RushDiorama
        automatic={automatic}
        automation={props.automation}
        playing={playing}
        started={started}
        state={state}
        onAction={act}
        selected={selected}
        onSelect={onSelect}
        eventPulse={juice}
        hitstop={hitstop}
      />
      <div class="rush-controls">
        <Show when={!started()}>
          <Button class="button button-primary" disabled={!ready()} onClick={start} type="button">
            {ready() ? copy().start : "等待规则接入…"}
          </Button>
        </Show>
        <Show when={started() && !ended()}>
          <Button
            class="button button-secondary"
            onClick={() => setPlaying((value) => !value)}
            type="button"
          >
            {playing() ? "暂停营业" : "继续营业"}
          </Button>
        </Show>
        <Show when={started() && automatic() && !ended()}>
          <span class="rush-speed" aria-label="播放倍速">
            <button
              aria-pressed={speed() === 1 ? "true" : "false"}
              onClick={() => setSpeed(1)}
              type="button"
            >
              1x
            </button>
            <button
              aria-pressed={speed() === 2 ? "true" : "false"}
              onClick={() => setSpeed(2)}
              type="button"
            >
              2x
            </button>
          </span>
        </Show>
        <Show when={ended()}>
          <Button class="button button-primary" onClick={start} type="button">
            再开一局
          </Button>
        </Show>
        <Button
          aria-pressed={sound.muted() ? "true" : "false"}
          class="button button-secondary"
          onClick={sound.toggle}
          type="button"
        >
          {sound.muted() ? "开启音效" : "静音"}
        </Button>
        <span class="rush-key-guide">
          <Show when={!automatic()}>
            <kbd>P</kbd> 暂停 <kbd>1–6</kbd> 选票 <kbd>Q/W</kbd> 派灶 <kbd>C</kbd> 确认{" "}
            <kbd>空格</kbd> 送餐
          </Show>
          <Show when={automatic()}>
            <kbd>P</kbd> 暂停 · 全自动模式无需手动操作
          </Show>
        </span>
      </div>
      <p class="rush-announcer" aria-live="polite">
        {!ready() ? (props.waitingNote ?? copy().paused) : started() ? note() : copy().paused}
      </p>
      <Show when={ended()}>
        <div class="rush-settlement" role="status">
          <strong>午市收档 · {state().score} 分</strong>
          <span>
            准时 {rushResult()?.onTime ?? settlementCounts().served} 单 · 晚送{" "}
            {rushResult()?.late ?? settlementCounts().late} 单 · 离席{" "}
            {rushResult()?.lost ?? settlementCounts().lost} 位 · 错单{" "}
            {rushResult()?.mistakes ?? state().mistakes} · 最长连击 ×
            {rushResult()?.bestCombo ?? state().bestCombo}
          </span>
          <p>
            {props.stage === 1
              ? settlementCounts().served >= 6
                ? "你已经亲手跑完一轮午市。右侧提交这一轮，接着让 AI 接管前台。"
                : "先熟悉节奏：点顾客接单，再点小票让空灶直接开火，成品从出餐口送出。"
              : props.stage === 2
                ? "看看 AI 接单台有没有漏掉“谁都不像”或“第一二名贴很近”的单。"
                : props.stage === 3
                  ? "回看哪一拍本该先做另一张票，再调整 priority。"
                  : props.stage === 4
                    ? "全自动系统已经跑完。回看气泡里的失误点，改代码后可立即重跑。"
                    : "这轮真实的超时与漏单，就是右侧补偿规则要处理的对象。"}
          </p>
          <span class="rush-settlement-audit">
            终态订单{" "}
            {state().tickets.filter((ticket) => ["served", "lost"].includes(ticket.status)).length}{" "}
            / {state().tickets.length}
          </span>
        </div>
      </Show>
      <p class="rush-footnote">
        {props.stage === 1
          ? "提示：前 20 秒只有少量顾客；点小票会直接进入空灶。"
          : props.stage === 4
            ? "Human Resource Machine 模式：规则跑起来后，你只观察、复盘、回去改代码。"
            : "同一座餐馆，自动化模块逐关接管；规则越完整，你手动点击的次数越少。"}
      </p>
    </section>
  );
}
