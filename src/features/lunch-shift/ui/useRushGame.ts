import { createEffect, createMemo, createSignal, onCleanup, onSettled, untrack } from "solid-js";
import type { ManualShiftAction } from "../domain/protocol.ts";
import {
  advanceRush,
  automateRush,
  createRushState,
  createRushStateFromOrders,
  RUSH_TICK_MS,
  rushDeadline,
  rushPhase,
  rushReport,
  type RushAction,
  type RushAutomation,
  type RushEvent,
  type RushOrderSeed,
  type RushReport,
  type RushState,
} from "../domain/rushGame";
import { baselineStoveTable, type StoveChoice } from "../domain/stove";
import type { StageIntroAction } from "./StageIntroOverlay";
import { useRushSound } from "./useRushSound";

const STAGE_COPY = {
  1: {
    eyebrow: "第 1 关 · 你来当班",
    title: "小满餐馆 · 午市开火",
    blurb: "今天你掌勺。哪张单进哪口灶、哪盘先送，都由你点。",
    start: "开门营业",
    paused: "先点小票，再点 A 或 B 灶。出锅后点小票，跑堂就会端走；一次只能端一盘。",
  },
  2: {
    eyebrow: "第 2 关 · 自动选灶",
    title: "小满餐馆 · 快慢灶分流",
    blurb: "这回 assign_stove 来选灶：B 留给加急单和快菜。你只管送餐。",
    start: "用这版规则开门",
    paused: "开门看看这版规则会不会把灶堵死。出锅以后，先送哪桌还是你说了算。",
  },
  3: {
    eyebrow: "第 3 关 · 自动排单",
    title: "小满餐馆 · 先做谁，规则说了算",
    blurb: "priority 给每张单打分，分高的先下锅。你接着送餐。",
    start: "按这版顺序开门",
    paused: "盯着灶一空时哪张小票先下锅。菜好了，还是你从出餐口端走。",
  },
  4: {
    eyebrow: "第 4 关 · 整店自动",
    title: "小满餐馆 · 晚高峰自动营业",
    blurb: "分灶、排单、送餐全由规则完成。暂停时检查哪一步卡住。",
    start: "开始晚高峰",
    paused: "店已经自己跑起来了，不用点票。用暂停和 2 倍速看哪一单出事。",
  },
} as const;

export type RushStageAutomation = RushAutomation & {
  priority: readonly number[] | null;
  assignment?: readonly StoveChoice[] | null;
};

export type RushGameProps = {
  stage: 1 | 2 | 3 | 4;
  automation: RushStageAutomation;
  seeds?: readonly RushOrderSeed[];
  ready?: boolean;
  waitingNote?: string;
  passed?: boolean;
  submitting?: boolean;
  onRequestRules?: () => void;
  onRunComplete?: (actions: ManualShiftAction[], report: RushReport, state: RushState) => void;
  onSubmit?: () => void;
  onNextStage?: () => void;
};

function actionAllowed(action: RushAction, automation: RushStageAutomation) {
  if (action.type === "step") return false;
  if (automation.kitchen !== "manual" && action.type === "cook") return false;
  if (automation.delivery === "auto" && action.type === "serve") return false;
  return true;
}

export function useRushGame(props: RushGameProps) {
  const copy = () => STAGE_COPY[props.stage];
  const [state, setState] = createSignal(
    untrack(() => (props.seeds ? createRushStateFromOrders(props.seeds) : createRushState())),
  );
  const [playing, setPlaying] = createSignal(false);
  const [started, setStarted] = createSignal(false);
  const [selected, setSelected] = createSignal<number | null>(null);
  const [note, setNote] = createSignal<string>(copy().paused);
  const [juice, setJuice] = createSignal<RushEvent[]>([]);
  const [hitstop, setHitstop] = createSignal(false);
  const [speed, setSpeed] = createSignal<0.5 | 1 | 2>(props.stage === 1 ? 0.5 : 1);
  const [actions, setActions] = createSignal<ManualShiftAction[]>([]);
  const [completed, setCompleted] = createSignal(false);
  const [rushResult, setRushResult] = createSignal<RushReport | null>(null);
  const [introOpen, setIntroOpen] = createSignal(true);
  const [guideArmed, setGuideArmed] = createSignal(false);
  const [useBaselineDemo, setUseBaselineDemo] = createSignal(false);
  const juiceTimers = new Map<number, number>();
  let hitstopTimer: number | undefined;
  const sound = useRushSound();

  const ended = () => state().tick >= state().duration;
  const served = () =>
    state().tickets.filter((ticket) => ticket.status === "served" && ticket.onTime).length;
  const lost = () => state().tickets.filter((ticket) => ticket.status === "lost").length;
  const phase = () => rushPhase(state().tick, state().duration);
  const ready = () => props.ready ?? true;
  const automatic = () => props.stage === 4;
  const automation = (): RushStageAutomation =>
    useBaselineDemo() && props.stage === 2
      ? { ...props.automation, kitchen: "priority", assignment: baselineStoveTable() }
      : props.automation;
  const firstTicket = () => state().tickets[0];
  const freeStation = () =>
    ([0, 1] as const).find(
      (station) =>
        !state().tickets.some(
          (ticket) => ticket.station === station && ticket.status === "cooking",
        ),
    );
  const selectedTicket = () => state().tickets.find((ticket) => ticket.id === selected());
  const nextQueuedTicket = () =>
    state()
      .tickets.filter((ticket) => ticket.status === "queued")
      .sort((a, b) => rushDeadline(a) - rushDeadline(b))[0];
  const readyTicket = () =>
    state()
      .tickets.filter((ticket) => ticket.status === "ready")
      .sort((a, b) => rushDeadline(a) - rushDeadline(b))[0];
  const quickQueuedTicket = () =>
    automation().kitchen === "manual" && !readyTicket() && selectedTicket()?.status !== "queued"
      ? nextQueuedTicket()
      : undefined;
  const runnerBusy = () => state().tickets.some((ticket) => ticket.status === "delivering");
  const guideStep = (): "ticket" | "serve" | null => {
    if (props.stage !== 1 || !guideArmed() || !started() || introOpen()) return null;
    const ticket = firstTicket();
    if (!ticket || ticket.status === "served" || ticket.status === "lost") return null;
    if (ticket.status === "ready") return "serve";
    if (ticket.status === "queued") return "ticket";
    return null;
  };

  const flashEvents = (gameEvents: RushEvent[]) => {
    const visibleEvents = gameEvents.filter((gameEvent) =>
      ["arrive", "reserve", "cook", "ready", "serve", "served", "lost"].includes(gameEvent.type),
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

  // Restart only when the rule contents change: parent seed getters may create
  // fresh arrays, but a single run must never mix two versions of a rule.
  const runSignature = createMemo(() =>
    JSON.stringify({
      stage: props.stage,
      seeds: props.seeds,
      automation: props.automation,
      ready: ready(),
    }),
  );
  let previousRunSignature = untrack(runSignature);
  let previousStage = untrack(() => props.stage);
  createEffect(runSignature, (signature) => {
    if (signature === previousRunSignature) return;
    previousRunSignature = signature;
    const stageChanged = previousStage !== untrack(() => props.stage);
    previousStage = untrack(() => props.stage);
    clearJuice();
    setPlaying(false);
    setStarted(false);
    setSelected(null);
    setActions([]);
    setCompleted(false);
    setRushResult(null);
    setSpeed(props.stage === 1 ? 0.5 : 1);
    setState(untrack(newState));
    setNote(untrack(copy).paused);
    setGuideArmed(false);
    setUseBaselineDemo(false);
    if (stageChanged) setIntroOpen(true);
  });

  const settle = (finalState: RushState) => {
    if (completed()) return;
    setCompleted(true);
    setPlaying(false);
    const report = rushReport(finalState);
    setRushResult(report);
    props.onRunComplete?.(actions(), report, finalState);
    setNote(
      `打烊！准时 ${report.onTime} 单 · 晚送 ${report.late} 单 · 离席 ${report.lost} 位 · 最长连击 ×${report.bestCombo}。`,
    );
  };

  const start = (options: { force?: boolean; baseline?: boolean } = {}) => {
    if (!options.force && !ready()) {
      setNote(props.waitingNote ?? "先点“运行这版规则”，再开门。");
      return;
    }
    clearJuice();
    setUseBaselineDemo(Boolean(options.baseline && props.stage === 2));
    setState(newState());
    setActions([]);
    setStarted(true);
    setIntroOpen(false);
    setGuideArmed(props.stage === 1);
    setSelected(null);
    setPlaying(true);
    setCompleted(false);
    setRushResult(null);
    setSpeed(props.stage === 1 ? 0.5 : 1);
    setNote(
      options.baseline
        ? "先按默认规则跑：哪口空就放哪口。两碗面一到，看加急单怎么被卡住。"
        : props.stage === 1
          ? "下一张小票快来了。点小票，再点 A 或 B 灶；出锅后点小票送餐。"
          : props.stage === 2
            ? "assign_stove 正在选灶。菜好了你来送，跑堂一次只能端一盘。"
            : props.stage === 3
              ? "灶一空，priority 分高的先下锅。你负责把菜送走。"
              : "整店自己跑。不用点票，看这套规则能撑多久。",
    );
  };

  const prepareReplay = () => {
    clearJuice();
    setPlaying(false);
    setStarted(false);
    setIntroOpen(true);
    setSelected(null);
    setActions([]);
    setCompleted(false);
    setRushResult(null);
    setState(newState());
    setSpeed(props.stage === 1 ? 0.5 : 1);
    setUseBaselineDemo(false);
    setGuideArmed(false);
    setNote("新一轮已经准备好。准备好了再开门，营业时可以随时暂停。");
  };

  createEffect(
    () => [playing(), speed(), automation(), props.seeds, props.stage] as const,
    ([isPlaying, currentSpeed]) => {
      if (!isPlaying) return;
      const timer = window.setInterval(() => {
        const before = state();
        let working = before;
        if (
          automation().intake !== "manual" ||
          automation().kitchen !== "manual" ||
          automation().delivery !== "manual"
        ) {
          working = automateRush(
            before,
            automation(),
            automation().priority,
            automation().assignment,
          );
        }
        const after = advanceRush(working, { type: "step" });
        const added = after.events.filter((event) => event.eventId > before.eventId);
        flashEvents(added);
        for (const gameEvent of added) {
          if (gameEvent.type === "lost" && selected() === gameEvent.ticketId) setSelected(null);
          if (gameEvent.type === "served") {
            setHitstop(true);
            window.clearTimeout(hitstopTimer);
            hitstopTimer = window.setTimeout(() => setHitstop(false), 110);
          }
          if (["lost", "served", "cook", "ready"].includes(gameEvent.type))
            sound.play(gameEvent.type);
        }
        if (rushPhase(before.tick, before.duration) !== rushPhase(after.tick, after.duration)) {
          setNote(
            rushPhase(after.tick, after.duration) === "warmup"
              ? "刚开门，客人不多。先把前几单顺出去。"
              : rushPhase(after.tick, after.duration) === "peak"
                ? "高峰来了。先看最等不起的那张票。"
                : "最后一波。盯着下一单预告，别把出餐顺序弄反。",
          );
          sound.play("phase");
        }
        setState(after);
        if (after.tick >= after.duration) settle(after);
      }, RUSH_TICK_MS / currentSpeed);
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
    if (!playing() || ended() || !actionAllowed(action, automation())) return;
    const before = state();
    const after = advanceRush(before, action);
    if (after === before) {
      if (action.type === "cook") setNote("这口灶还占着。换一口，或等锅里的菜先出来。");
      else if (action.type === "serve") setNote("跑堂还在送餐，等他回到出餐口再端下一盘。");
      return;
    }
    record(action);
    setState(after);
    const event = after.events.find((item) => item.eventId === after.eventId);
    if (event) flashEvents([event]);
    if (action.type === "cook") {
      setSelected(null);
      setNote("下锅了。两口灶能同时开火，别忘了看出餐口。");
      sound.play("cook");
    } else if (action.type === "serve") {
      setSelected(null);
      setNote("跑堂出发了。准时送到能续连击，加急单分更多。");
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
    setSelected(id);
  };

  createEffect(
    () => [guideArmed(), firstTicket()?.status] as const,
    ([armed, status]) => {
      if (armed && (status === "served" || status === "lost")) setGuideArmed(false);
    },
  );

  const openIntro = () => {
    setPlaying(false);
    setIntroOpen(true);
    setGuideArmed(false);
  };
  const openRules = () => {
    setIntroOpen(false);
    setGuideArmed(false);
    setUseBaselineDemo(false);
    props.onRequestRules?.();
  };
  const handleIntroAction = (action: StageIntroAction) => {
    if (action === "restart") {
      prepareReplay();
      return;
    }
    if (action === "rules") {
      openRules();
      return;
    }
    if (action === "resume") {
      setIntroOpen(false);
      setGuideArmed(props.stage === 1);
      setPlaying(true);
      return;
    }
    if (action === "skip") {
      setIntroOpen(false);
      setGuideArmed(false);
      if (ready()) start({ force: true });
      else openRules();
      return;
    }
    if (action === "preview") {
      start({ force: true, baseline: true });
      return;
    }
    if (!ready()) {
      openRules();
      return;
    }
    start();
  };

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
      ? "点小票 → 点灶下锅 → 菜熟后点小票送餐"
      : props.stage === 2
        ? "A 普通灶 · B 快道灶 · 慢菜可以先等"
        : props.stage === 3
          ? "规则自动选票，你负责送餐"
          : props.stage === 4
            ? "整店自动运行 · 可暂停 · 可 2 倍速"
            : "整店自动运行 · 观察规则如何接班";

  return {
    copy,
    state,
    playing,
    setPlaying,
    started,
    selected,
    note,
    juice,
    hitstop,
    speed,
    setSpeed,
    prepareReplay,
    rushResult,
    introOpen,
    sound,
    ended,
    served,
    lost,
    phase,
    ready,
    automatic,
    automation,
    freeStation,
    selectedTicket,
    readyTicket,
    quickQueuedTicket,
    runnerBusy,
    guideStep,
    act,
    onSelect,
    start,
    openIntro,
    handleIntroAction,
    settlementCounts,
    progressLabel,
    stageHint,
  };
}
