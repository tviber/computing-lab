import { Button } from "@ui-sdk/solid/button";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onSettled,
  Show,
  untrack,
} from "solid-js";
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
import { MANUAL_PASS_ON_TIME } from "../domain/stages";
import { baselineStoveTable, type StoveChoice } from "../domain/stove";
import { RushDiorama } from "./RushDiorama";
import { StageIntroOverlay, type StageIntroAction } from "./StageIntroOverlay";
import "./rushGame.css";
import "./rushStageChrome.css";
import "./stageIntro.css";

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
  5: {
    eyebrow: "第 5 关 · 打烊算账",
    title: "小满餐馆 · 给问题单补偿",
    blurb: "晚市收摊。刚才晚送和没送到的单，现在由你来补。",
    start: "回看晚市并算账",
    paused: "舞台停在刚才那一轮。右边一张张处理出问题的单。",
  },
} as const;

export type RushStageAutomation = RushAutomation & {
  priority: readonly number[] | null;
  assignment?: readonly StoveChoice[] | null;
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
          arrive: [740, 0.095, "sine"],
          cook: [185, 0.2, "sawtooth"],
          serve: [920, 0.1, "triangle"],
          served: [1040, 0.18, "sine"],
          lost: [115, 0.34, "triangle"],
          phase: [560, 0.16, "sine"],
        };
        const [frequency, duration, wave] = notes[type] ?? [440, 0.08, "sine"];
        oscillator.type = wave;
        oscillator.frequency.setValueAtTime(frequency, now);
        if (type === "served")
          oscillator.frequency.exponentialRampToValueAtTime(frequency * 1.45, now + duration);
        if (type === "lost") oscillator.frequency.exponentialRampToValueAtTime(70, now + duration);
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

function actionAllowed(action: RushAction, automation: RushStageAutomation) {
  if (action.type === "step") return false;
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
  passed?: boolean;
  submitting?: boolean;
  onRequestRules?: () => void;
  onRunComplete?: (actions: ManualShiftAction[], report: RushReport, state: RushState) => void;
  onSubmit?: () => void;
  onNextStage?: () => void;
}) {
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
  const [speed, setSpeed] = createSignal<1 | 2>(1);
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
  const automatic = () => props.stage === 4 || props.stage === 5;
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
    setSpeed(1);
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
    setSpeed(1);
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
            : "按真正出问题的订单算补偿";

  return (
    <section aria-label="餐馆营业挑战" class={`rush-game rush-game--stage-${props.stage}`}>
      <header class="rush-header">
        <div class="rush-header-copy">
          <p class="eyebrow">{copy().eyebrow}</p>
          <h2>{copy().title}</h2>
          <p>{copy().blurb}</p>
        </div>
        <div class="rush-score" aria-label="这一轮成绩">
          <strong>{(((state().duration - state().tick) * RUSH_TICK_MS) / 1000).toFixed(1)}s</strong>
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
        <i style={{ transform: `scaleX(${state().tick / state().duration})` }} />
        <span>{stageHint()}</span>
      </div>
      <div
        class={`rush-stage-frame${guideStep() === "ticket" ? " is-guide-ticket" : ""}${guideStep() === "serve" ? " is-guide-serve" : ""}`}
      >
        <RushDiorama
          automatic={automatic}
          automation={automation()}
          playing={playing}
          started={started}
          state={state}
          onAction={act}
          selected={selected}
          onSelect={onSelect}
          eventPulse={juice}
          hitstop={hitstop}
        />
        <button class="rush-rulebook-button" onClick={openIntro} type="button">
          规则卡
        </button>
        <Show when={guideStep()}>
          {(step) => (
            <div class="rush-guide-bubble" role="status">
              {step() === "ticket" ? "点这里下锅！" : "点这里端给顾客！"}
            </div>
          )}
        </Show>
        <Show when={introOpen()}>
          <StageIntroOverlay
            ended={ended()}
            onAction={handleIntroAction}
            passed={props.passed ?? false}
            stage={props.stage}
            started={started()}
          />
        </Show>
      </div>
      <div
        aria-label="触屏快捷操作"
        class={`rush-touch-actions${started() && !ended() ? " is-live" : ""}`}
      >
        <Show when={automation().delivery === "manual" ? readyTicket() : undefined}>
          {(ticket) => (
            <Button
              class="button button-primary"
              disabled={!playing() || runnerBusy() || automation().delivery !== "manual"}
              onClick={() => act({ type: "serve", id: ticket().id })}
              type="button"
            >
              🥡 一键出餐 · {ticket().id} 号
            </Button>
          )}
        </Show>
        <Show
          when={
            automation().kitchen === "manual" &&
            !readyTicket() &&
            selectedTicket()?.status === "queued" &&
            freeStation() !== undefined
          }
        >
          <Button
            class="button button-primary"
            disabled={
              !playing() || automation().kitchen !== "manual" || freeStation() === undefined
            }
            onClick={() => {
              const ticket = selectedTicket();
              const station = freeStation();
              if (ticket && station !== undefined) act({ type: "cook", id: ticket.id, station });
            }}
            type="button"
          >
            🔥 放进 {freeStation() === 0 ? "A" : "B"} 灶 · {selectedTicket()?.id} 号
          </Button>
        </Show>
        <Show when={quickQueuedTicket()}>
          {(ticket) => (
            <Button
              class="button button-primary"
              disabled={!playing()}
              onClick={() => onSelect(ticket().id)}
              type="button"
            >
              选最急的小票 · {ticket().id} 号
            </Button>
          )}
        </Show>
        <Button
          class="button button-secondary"
          disabled={!started() || ended()}
          onClick={() => setPlaying((value) => !value)}
          type="button"
        >
          {playing() ? "暂停" : "继续"}
        </Button>
      </div>
      <div class="rush-controls">
        <Show when={!started() && !introOpen()}>
          <Button
            class="button button-primary"
            disabled={!ready()}
            onClick={() => start()}
            type="button"
          >
            {ready() ? copy().start : "先运行规则"}
          </Button>
        </Show>
        <Show when={started() && !ended()}>
          <Button
            class="button button-secondary rush-pause-control"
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
          <Button class="button button-primary" onClick={() => start()} type="button">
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
      </div>
      <p class="rush-announcer" aria-live="polite">
        {!ready() && !started()
          ? (props.waitingNote ?? copy().paused)
          : started()
            ? note()
            : copy().paused}
      </p>
      <Show when={ended()}>
        <div class="rush-settlement" role="status">
          <strong>营业收档 · {state().score} 分</strong>
          <span class="rush-stars" aria-label={`${rushResult()?.stars ?? 0} 星评价`}>
            {"★".repeat(rushResult()?.stars ?? 0)}
            {"☆".repeat(3 - (rushResult()?.stars ?? 0))}
            {" · "}加急准时 {rushResult()?.urgentOnTime ?? 0} / {rushResult()?.urgentTotal ?? 0}
          </span>
          <For each={rushResult()?.strategyNotes ?? []}>{(text) => <p>{text}</p>}</For>
          <span>
            准时 {rushResult()?.onTime ?? settlementCounts().served} 单 · 晚送{" "}
            {rushResult()?.late ?? settlementCounts().late} 单 · 离席{" "}
            {rushResult()?.lost ?? settlementCounts().lost} 位 · 最长连击 ×
            {rushResult()?.bestCombo ?? state().bestCombo}
          </span>
          <p>
            {props.stage === 1
              ? settlementCounts().served >= MANUAL_PASS_ON_TIME
                ? "这轮跑完了。提交后，会照你刚才的点击再跑一遍，记下成绩。"
                : "还差一点。慢菜先来时，可以先留一口灶，等快菜或加急单先下锅。"
              : props.stage === 2
                ? "看右边：同一批单，默认规则救回几单加急？你的规则又救回几单？"
                : props.stage === 3
                  ? "哪一单选错了，就展开右边的场景看一眼，再改 priority。"
                  : props.stage === 4
                    ? "这轮跑完了。哪张单出事，就点舞台上的气泡回看。改完规则可以再跑。"
                    : "这些就是刚才真出问题的单。右边一张张算补偿。"}
          </p>
          <span class="rush-settlement-audit">
            已结束订单{" "}
            {state().tickets.filter((ticket) => ["served", "lost"].includes(ticket.status)).length}{" "}
            / {state().tickets.length}
          </span>
          <Show when={props.onSubmit}>
            <div class="rush-settlement-actions">
              <Button
                class="button button-primary"
                disabled={props.submitting}
                onClick={() => props.onSubmit?.()}
                type="button"
              >
                {props.submitting ? "正在提交…" : props.stage === 1 ? "提交本关" : "提交判题"}
              </Button>
              <Show when={props.passed && props.onNextStage}>
                <Button
                  class="button button-secondary"
                  onClick={() => props.onNextStage?.()}
                  type="button"
                >
                  下一关
                </Button>
              </Show>
              <Show when={props.passed}>
                <span class="rush-settlement-next">本关已通过</span>
              </Show>
            </div>
          </Show>
        </div>
      </Show>
      <p class="rush-footnote">
        {props.stage === 1
          ? `过关：8 张单里准时送到 ${MANUAL_PASS_ON_TIME} 张。3 星要加急一张不晚、8 张连着准时，还得让过一次灶。`
          : props.stage === 4
            ? "这关不用点票。开门后，你只负责看、暂停、改代码。"
            : "每关都会多自动一步。先看舞台出了什么事，再回右边改规则。"}
      </p>
    </section>
  );
}
