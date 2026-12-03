import { Button } from "@ui-sdk/solid/button";
import { For, Show } from "solid-js";
import { RUSH_TICK_MS } from "../domain/rushGame";
import { MANUAL_PASS_ON_TIME } from "../domain/stages";
import { RushDiorama } from "./RushDiorama";
import { StageIntroOverlay } from "./StageIntroOverlay";
import { useRushGame, type RushGameProps } from "./useRushGame";
import "./rushGame.css";
import "./rushStageChrome.css";
import "./stageIntro.css";

export type { RushStageAutomation } from "./useRushGame.ts";

export function RushGame(props: RushGameProps) {
  const {
    act,
    automatic,
    automation,
    copy,
    ended,
    freeStation,
    guideStep,
    handleIntroAction,
    hitstop,
    introOpen,
    juice,
    lost,
    note,
    onSelect,
    openIntro,
    prepareReplay,
    phase,
    playing,
    progressLabel,
    quickQueuedTicket,
    ready,
    readyTicket,
    rushResult,
    runnerBusy,
    selected,
    selectedTicket,
    served,
    setPlaying,
    setSpeed,
    settlementCounts,
    sound,
    speed,
    stageHint,
    start,
    started,
    state,
  } = useRushGame(props);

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
        <Show when={!introOpen() && (!started() || ended())}>
          <Button
            class="button button-primary"
            disabled={!ready()}
            onClick={() => (ended() ? prepareReplay() : start())}
            type="button"
          >
            {ended() ? "再开一局" : copy().start}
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
        <Show when={started() && !ended()}>
          <span class="rush-speed" aria-label="播放倍速">
            <button
              aria-pressed={speed() === 0.5 ? "true" : "false"}
              onClick={() => setSpeed(0.5)}
              type="button"
            >
              0.5x
            </button>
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
                  : "这轮跑完了。哪张单出事，就回看原因。改完规则可以挑战同一批订单。"}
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
