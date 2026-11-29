import { Button } from "@ui-sdk/solid/button";
import { createEffect, createMemo, createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import {
  advanceRush,
  autoRushStep,
  createRushState,
  RUSH_DURATION,
  RUSH_TICK_MS,
  rushPatience,
  rushActionableTickets,
  rushPhase,
  type RushAction,
  type RushEvent,
  type RushTicket,
} from "../domain/rushGame";
import { RushDiorama } from "./RushDiorama";
import "./rushGame.css";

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
        // Audio is optional; game state and visible feedback remain authoritative.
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

export function RushGame() {
  const [state, setState] = createSignal(createRushState());
  const [playing, setPlaying] = createSignal(false);
  const [started, setStarted] = createSignal(false);
  const [automatic, setAutomatic] = createSignal(false);
  const [selected, setSelected] = createSignal<number | null>(null);
  const [note, setNote] = createSignal("直接点顾客接单，再把小票派进空灶。");
  const [juice, setJuice] = createSignal<RushEvent[]>([]);
  const [hitstop, setHitstop] = createSignal(false);
  const [rushResult, setRushResult] = createSignal<{
    score: number;
    onTime: number;
    late: number;
    lost: number;
    mistakes: number;
    bestCombo: number;
  } | null>(null);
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

  const start = (auto = false) => {
    clearJuice();
    setState(createRushState());
    setStarted(true);
    setAutomatic(auto);
    setSelected(null);
    setPlaying(true);
    setRushResult(null);
    setNote(
      auto
        ? "自动排单机开始营业；观察它怎么在加急单、长菜和容量间取舍。"
        : "直接点顾客气泡接单 → 点一张小票 → 点空灶下锅。",
    );
  };

  createEffect(
    () => playing(),
    (isPlaying) => {
      if (!isPlaying) return;
      const timer = window.setInterval(() => {
        const before = state();
        const after = automatic() ? autoRushStep(before) : advanceRush(before, { type: "step" });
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
              ? "开场热身：熟悉两口灶，优先接走加急小票。"
              : rushPhase(after.tick) === "peak"
                ? "午高峰到了！先核实模糊单，别让长菜堵住唯一空灶。"
                : "最后冲刺：不再进新客，清空厨房，把熟客送走！",
          );
          sound.play("phase");
        }
        setState(after);
        if (after.tick >= RUSH_DURATION) {
          setPlaying(false);
          setRushResult({
            score: after.score,
            onTime: after.tickets.filter((ticket) => ticket.status === "served" && ticket.onTime)
              .length,
            late: after.tickets.filter((ticket) => ticket.status === "served" && !ticket.onTime)
              .length,
            lost: after.tickets.filter((ticket) => ticket.status === "lost").length,
            mistakes: after.mistakes,
            bestCombo: after.bestCombo,
          });
          setNote(
            `打烊！${after.score} 分 · 准时 ${after.tickets.filter((ticket) => ticket.status === "served" && ticket.onTime).length} · 晚送 ${after.tickets.filter((ticket) => ticket.status === "served" && !ticket.onTime).length} · 离席 ${after.tickets.filter((ticket) => ticket.status === "lost").length} · 最长连击 ${after.bestCombo}。`,
          );
        }
      }, RUSH_TICK_MS);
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

  const act = (action: RushAction) => {
    if (!playing() || automatic()) return;
    const before = state();
    const after = advanceRush(before, action);
    if (after === before) {
      if (action.type === "cook") setNote("这口灶还没空，先派到另一口，或等锅里的菜出锅。");
      else if (action.type === "serve") setNote("跑堂还在送餐，等他回到出餐口再端下一盘。");
      else if (action.type === "confirm") setNote("确认台正处理另一张小票，等前台空下来再核实。");
      return;
    }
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
          : "小票接好了！选票再派灶，黄色可疑单可以先确认。",
      );
      sound.play(action.type === "confirm" ? "confirm" : "intake");
    } else if (action.type === "cook") {
      setSelected(action.id);
      setNote("滋啦！两口灶并行，别忘了盯着出餐口。");
      sound.play("cook");
    } else if (action.type === "serve") {
      setSelected(action.id);
      setNote("跑堂出发！准时送达会给连击与加急奖励。");
      sound.play("serve");
    }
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
      if (freeStations().includes(station as 0 | 1))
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

  const ticketName = (ticket: RushTicket) =>
    `${ticket.urgent ? "⚡加急" : "普通"} ${ticket.id}号 · ${ticket.dish}`;
  const ticketAction = (ticket: RushTicket) => {
    if (ticket.status === "incoming") act({ type: "intake", id: ticket.id });
    else if (ticket.status === "queued") setSelected(ticket.id);
    else if (ticket.status === "ready") act({ type: "serve", id: ticket.id });
  };
  const settlementCounts = () => ({
    served: state().tickets.filter((ticket) => ticket.status === "served" && ticket.onTime).length,
    delivered: state().tickets.filter((ticket) => ticket.status === "served").length,
    late: state().tickets.filter((ticket) => ticket.status === "served" && !ticket.onTime).length,
    lost: state().tickets.filter((ticket) => ticket.status === "lost").length,
  });

  return (
    <section aria-label="午高峰生存挑战" class={`rush-game${hitstop() ? " is-hitstop" : ""}`}>
      <header class="rush-header">
        <div>
          <p class="eyebrow">一分钟街机挑战</p>
          <h2>小满餐馆 · 午市开火</h2>
          <p>一位前台、两口灶、一个跑堂。看清小票，先送对的人。</p>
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
        <span>
          {phase() === "warmup"
            ? "01 / 热身"
            : phase() === "peak"
              ? "02 / 午高峰"
              : phase() === "sprint"
                ? "03 / 最后冲刺"
                : "打烊"}
        </span>
        <i style={{ transform: `scaleX(${state().tick / RUSH_DURATION})` }} />
        <span>
          {phase() === "warmup"
            ? "熟悉两口灶"
            : phase() === "peak"
              ? "新客连批到店"
              : phase() === "sprint"
                ? "进客停止 · 清台"
                : "本局结算"}
        </span>
      </div>
      <RushDiorama
        automatic={automatic}
        playing={playing}
        started={started}
        state={state}
        onAction={act}
        selected={selected}
        onSelect={setSelected}
        eventPulse={juice}
        hitstop={hitstop}
      />
      <details class="rush-stage-controls">
        <summary>辅助操作与订单列表 · 鼠标、触屏或键盘也可直接玩舞台</summary>
        <div class="rush-aux-grid">
          <div class="rush-stage-zone">
            <span class="rush-zone-title">顾客与厨房小票</span>
            <For each={visibleControls()}>
              {(ticketId) => {
                const ticket = () => state().tickets.find((item) => item.id === ticketId)!;
                return (
                  <div
                    class={`rush-order rush-order--${ticket().status}${ticket().urgent ? " is-urgent" : ""}${ticket().suspicious ? " is-suspicious" : ""}${selected() === ticketId ? " is-selected" : ""}`}
                    data-ticket-id={ticketId}
                  >
                    <button
                      class="rush-order-main"
                      aria-pressed={selected() === ticketId ? "true" : "false"}
                      disabled={
                        !playing() ||
                        automatic() ||
                        !["incoming", "queued", "ready"].includes(ticket().status)
                      }
                      onClick={() => ticketAction(ticket())}
                      type="button"
                    >
                      <span class="rush-order-label">
                        {ticket().urgent ? "⚡ 加急" : "小票"} · {ticket().id} 号
                      </span>
                      <strong>
                        {ticket().status === "incoming"
                          ? `「${ticket().request}」`
                          : ticketName(ticket())}
                      </strong>
                      <span class="rush-order-status">
                        {ticket().status === "incoming"
                          ? "点我接单"
                          : ticket().status === "queued"
                            ? "选中后派灶"
                            : ticket().status === "ready"
                              ? "出锅 · 点我送餐"
                              : `人工确认中 · ${Math.max(0, (ticket().finish! - state().tick) / 10).toFixed(1)}s`}
                      </span>
                      <span class="rush-order-patience">
                        <i
                          style={{
                            width: `${rushPatience(ticket(), state().tick) * 100}%`,
                          }}
                        />
                      </span>
                    </button>
                    <Show
                      when={ticket().suspicious && ["incoming", "queued"].includes(ticket().status)}
                    >
                      <Button
                        class="rush-confirm"
                        disabled={!playing() || automatic()}
                        onClick={() => act({ type: "confirm", id: ticketId })}
                        type="button"
                      >
                        C 确认 1.2 秒
                      </Button>
                    </Show>
                    <Show when={ticket().status === "queued"}>
                      <div class="rush-aux-stations">
                        <For each={[0, 1] as const}>
                          {(station) => (
                            <Button
                              disabled={
                                !playing() || automatic() || !freeStations().includes(station)
                              }
                              onClick={() => act({ type: "cook", id: ticketId, station })}
                              type="button"
                            >
                              派灶 {station === 0 ? "A" : "B"}
                            </Button>
                          )}
                        </For>
                      </div>
                    </Show>
                  </div>
                );
              }}
            </For>
            <Show when={visibleControls().length === 0}>
              <p class="rush-empty">台面已清空，目光转去厨房。</p>
            </Show>
          </div>
          <div class="rush-stage-zone">
            <span class="rush-zone-title">灶台与出餐口</span>
            <div class="rush-aux-stations">
              <For each={[0, 1] as const}>
                {(station) => {
                  const ticket = () =>
                    active().find(
                      (item) =>
                        ["cooking", "rework"].includes(item.status) && item.station === station,
                    );
                  const focused = () =>
                    state().tickets.find(
                      (item) => item.id === selected() && item.status === "queued",
                    );
                  return (
                    <Button
                      disabled={!playing() || automatic() || Boolean(ticket()) || !focused()}
                      onClick={() => focused() && act({ type: "cook", id: focused()!.id, station })}
                      type="button"
                    >
                      灶 {station === 0 ? "A" : "B"} ·{" "}
                      {ticket()
                        ? ticket()!.status === "rework"
                          ? "返工中"
                          : ticket()!.dish
                        : "空闲"}
                    </Button>
                  );
                }}
              </For>
            </div>
            <Show when={active().some((ticket) => ticket.status === "ready")}>
              <For each={active().filter((ticket) => ticket.status === "ready")}>
                {(ticket) => (
                  <Button
                    disabled={
                      !playing() ||
                      automatic() ||
                      active().some((item) => item.status === "delivering")
                    }
                    onClick={() => act({ type: "serve", id: ticket.id })}
                    type="button"
                  >
                    出餐口送出 {ticket.id} 号
                  </Button>
                )}
              </For>
            </Show>
            <Show
              when={!active().some((ticket) => ["ready", "delivering"].includes(ticket.status))}
            >
              <p class="rush-empty">空盘位，准备接下一份。</p>
            </Show>
          </div>
        </div>
      </details>
      <div class="rush-controls">
        <Show when={!started()}>
          <Button class="button button-primary" onClick={() => start()} type="button">
            开门！我来接单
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
        <Show when={ended()}>
          <Button class="button button-primary" onClick={() => start()} type="button">
            再开一局
          </Button>
        </Show>
        <Show when={started()}>
          <Button class="button button-secondary" onClick={() => start(true)} type="button">
            自动排单机对照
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
          <kbd>P</kbd> 暂停 <kbd>1–6</kbd> 选票 <kbd>Q/W</kbd> 派灶 <kbd>C</kbd> 确认{" "}
          <kbd>空格</kbd> 送餐
        </span>
      </div>
      <p class="rush-announcer" aria-live="polite">
        {started() ? note() : "点顾客直接接单，选中厨房小票后点空灶派单，成品从出餐口直接送走。"}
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
            {state().mistakes
              ? "模糊小票没核实，返工吃掉了灶台容量；试试先用系统规则把高风险单挑出来。"
              : settlementCounts().served >= 12 && settlementCounts().lost <= 3
                ? "漂亮地扛住了午市！回到实验里，把这套急单优先级和容量规则写进系统。"
                : settlementCounts().delivered >= 5
                  ? "送走了一批客人，但还有订单被高峰压住；回到实验里优化 intake 和 priority 规则。"
                  : "午高峰把厨房压住了。试着先接加急单、让两口灶并行，再把成品及时送出。"}
          </p>
          <span class="rush-settlement-audit">
            终态订单{" "}
            {state().tickets.filter((ticket) => ["served", "lost"].includes(ticket.status)).length}{" "}
            / {state().tickets.length}
          </span>
        </div>
      </Show>
      <p class="rush-footnote">
        教学提示：识别模型能看懂顾客说什么；排单规则还要同时考虑加急期限、烹饪时长和瓶颈容量。
      </p>
    </section>
  );
}
