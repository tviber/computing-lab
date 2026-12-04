import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { Icon } from "../../../shared/ui/Icon";
import { checkPriorityTable, PRIORITY_STARTER_CODE } from "../domain/priority.ts";
import type { FullAutoDraft } from "../domain/protocol.ts";
import type { RushState } from "../domain/rushGame.ts";
import { checkStoveTable, STOVE_REFERENCE_CODE, STOVE_STARTER_CODE } from "../domain/stove.ts";
import {
  advanceChallengeSession,
  challengeWarning,
  canContinueChallengeWave,
  continueChallengeWave,
  chooseChallengeOffer,
  chooseChallengeUpgrade,
  createChallengeSession,
  queueChallengeRules,
  rescueChallenge,
  type ChallengeSession,
} from "../domain/challengeSession.ts";
import { normalizeWaveSeed, WAVE_PRESETS, type WavePreset } from "../domain/waveGenerator.ts";
import { runPriorityTable, runStoveTable } from "../runtime/pyodideRunner.ts";
import { CodeEditor } from "./CodeEditor.tsx";
import { RushDiorama } from "./RushDiorama.tsx";
import {
  readChallengeRecord,
  writeChallengeRecord,
  type ChallengeRecord,
} from "./challengeRecords.ts";

const PHASE_LABEL = {
  prelude: "来客预告",
  burst: "订单爆发",
  breather: "清队喘息",
  closed: "营业收档",
};
const FINITE_PHASE_LABEL = {
  prelude: "来单阶段",
  burst: "来单阶段",
  breather: "清队收尾",
  closed: "营业收档",
};
const THEMES: Record<WavePreset, { title: string; forecast: string }> = {
  "slow-flood": {
    title: "面馆团购",
    forecast: "牛肉面团餐先来，加急炒饭随后赶到。记得给快菜留灶。",
  },
  "urgent-burst": {
    title: "下课铃响",
    forecast: "一群赶时间的学生即将到店。留意出餐口和跑堂节奏。",
  },
  "starvation-trap": {
    title: "被忘记的老顾客",
    forecast: "加急单不断插入，角落普通单已经等了很久。别只看 urgent。",
  },
  "endless-rush": {
    title: "今晚不打烊",
    forecast: "每波更忙。预告、爆发、喘息交替，三次失单或晚送后打烊。",
  },
};
export function PressureChallenge(props: {
  assignment: FullAutoDraft["assignment"];
  priority: FullAutoDraft["priority"];
  assignCode: string;
  priorityCode: string;
  onBack: () => void;
}) {
  const [preset, setPreset] = createSignal<WavePreset>("slow-flood");
  const [seed, setSeed] = createSignal("lunch-2026");
  const [assignCode, setAssignCode] = createSignal(props.assignCode || STOVE_STARTER_CODE);
  const [priorityCode, setPriorityCode] = createSignal(props.priorityCode || PRIORITY_STARTER_CODE);
  const [session, setSession] = createSignal<ChallengeSession | null>(null);
  const [playing, setPlaying] = createSignal(false);
  const [speed, setSpeed] = createSignal<1 | 2 | 4>(1);
  const [running, setRunning] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [note, setNote] = createSignal("先选一种威胁，再让你的规则带队营业。");
  const [previous, setPrevious] = createSignal<ChallengeRecord | null>(null);
  const [best, setBest] = createSignal<ChallengeRecord | null>(null);
  const [replay, setReplay] = createSignal<readonly RushState[] | null>(null);
  const [replayIndex, setReplayIndex] = createSignal(0);
  let disposed = false;
  let challengeRunId = 0;
  onCleanup(() => {
    disposed = true;
  });
  const theme = createMemo(() => THEMES[session()?.preset ?? preset()]);
  const stageState = () => replay()?.[replayIndex()] ?? session()!.state;
  const pulses = () => {
    const state = stageState();
    return state.events.filter((event) => state.tick - event.tick < 12);
  };
  const complete = (final: ChallengeSession) => {
    setPlaying(false);
    setNote("打烊。选一条失误回看现场，再改规则挑战同一批客人。");
    const variant = final.stats.rescueUses > 0 ? "assisted" : "pure";
    const previousRecord = readChallengeRecord(final.preset, final.seed, variant);
    setPrevious(previousRecord?.last ?? null);
    writeChallengeRecord(final.preset, final.seed, variant, {
      stats: final.stats,
      reputation: final.reputation,
      failureCounts: final.failureCounts,
    });
    setBest(readChallengeRecord(final.preset, final.seed, variant)?.best ?? null);
  };
  const tick = () => {
    const before = session();
    if (!before || before.ended) return;
    const after = advanceChallengeSession(before);
    setSession(after);
    if (after.ended) complete(after);
    else if (after.awaitingDecision) {
      setPlaying(false);
      setNote("这一波暂告一段落。时间已停住，先选下一波经营方式，再继续营业。");
    }
  };
  createEffect(
    () => [playing(), speed()] as const,
    ([active, rate]) => {
      if (!active) return;
      const timer = window.setInterval(tick, 100 / rate);
      return () => window.clearInterval(timer);
    },
  );
  const compile = async (fresh: boolean) => {
    if (!fresh && session()?.preset !== "endless-rush") return;
    if (fresh) setPlaying(false);
    setRunning(true);
    setError(null);
    if (fresh) challengeRunId++;
    const compileRunId = challengeRunId;
    const captured = {
      preset: preset(),
      seed: normalizeWaveSeed(seed()),
      assignCode: assignCode(),
      priorityCode: priorityCode(),
    };
    try {
      const assignment = checkStoveTable(
        captured.assignCode === (props.assignCode || STOVE_STARTER_CODE) && props.assignment
          ? props.assignment
          : await runStoveTable(captured.assignCode),
      );
      const priority = checkPriorityTable(
        captured.priorityCode === (props.priorityCode || PRIORITY_STARTER_CODE) && props.priority
          ? props.priority
          : await runPriorityTable(captured.priorityCode),
      );
      if (!assignment.table || !priority.table)
        throw new Error(assignment.errors[0] ?? priority.errors[0] ?? "这两条规则还不能运行。");
      if (disposed) return;
      if (!fresh) {
        const current = session();
        if (compileRunId !== challengeRunId || !current || current.ended) {
          setNote("本局已结束或已切换，规则已保留在编辑器中。");
          return;
        }
        setSession(
          queueChallengeRules(current, {
            assignment: assignment.table,
            priority: priority.table,
          }),
        );
        setNote("新版已排班，将在下一波启用；当前波继续使用原规则。");
        return;
      }
      if (fresh || !session() || session()!.ended) {
        setPrevious(null);
        setBest(null);
        setSession(
          createChallengeSession({
            preset: captured.preset,
            seed: captured.seed,
            assignment: assignment.table,
            priority: priority.table,
          }),
        );
        setReplay(null);
        setSpeed(1);
        setPlaying(true);
        setNote("看好预告，规则正在接管厨房。暂停可以检查每张小票。");
      } else {
        setSession(
          queueChallengeRules(session()!, {
            assignment: assignment.table,
            priority: priority.table,
          }),
        );
        setNote("新版已排班，将在下一波启用；当前波继续使用原规则。");
      }
    } catch (issue) {
      if (!disposed) setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      if (!disposed) setRunning(false);
    }
  };
  const difference = () => {
    const before = previous();
    const now = session();
    if (!before || !now) return "这是这组 seed 的第一把纪录。";
    const saved = now.stats.onTime - before.stats.onTime;
    const seconds = (now.stats.elapsedTicks - before.stats.elapsedTicks) / 10;
    const throughput = now.stats.throughput - before.stats.throughput;
    const failures = now.stats.lost + now.stats.late - before.stats.lost - before.stats.late;
    return `同 seed 对比上一把：准时单 ${saved >= 0 ? "+" : ""}${saved} · 吞吐 ${throughput >= 0 ? "+" : ""}${throughput.toFixed(1)} 单/分 · 失单/晚送 ${failures >= 0 ? "+" : ""}${failures} · 坚持时长 ${seconds >= 0 ? "+" : ""}${seconds.toFixed(1)} 秒`;
  };
  const tryFastLane = () => {
    setAssignCode(STOVE_REFERENCE_CODE);
    setPriorityCode(`def priority(urgent, wait, cook):
    # 先让快道跑起来；仍要观察普通单是否等得太久
    return (2 if urgent else 0) + (1 if wait >= 12 else 0)
`);
    setNote("已填入快道策略，尚未运行。用同一种子重跑，看看它救回了谁、又让谁等久了。");
  };
  const continueWave = () => {
    const current = session();
    if (!current) return;
    const after = continueChallengeWave(current);
    if (after === current) return;
    setSession(after);
    setPlaying(true);
    setNote("经营安排已确认。先清掉这波积压，下一波将按新安排到店。");
  };
  const rescue = (kind: "serve" | "soothe") => {
    const before = session();
    if (!before || before.ended || replay()) return;
    const after = rescueChallenge(before, kind);
    setSession(after);
    setNote(
      after === before
        ? "现在没有适合这次救场的订单。"
        : kind === "serve"
          ? "店长亲自端菜，跑堂接着忙。"
          : "这一桌愿意再等一会儿。趁现在把单送出去。",
    );
  };
  return (
    <section class="lunch-challenge-panel" aria-label="压力挑战">
      <header class="lunch-challenge-header">
        <div>
          <p class="eyebrow">选做挑战 · 我的规则开餐馆</p>
          <h1>压力测试 · 极端订单分布</h1>
          <p>{theme().forecast}</p>
        </div>
        <button class="button button-secondary" type="button" onClick={props.onBack}>
          <Icon name="chevron-left" size={14} />
          返回主线
        </button>
      </header>
      <div class="lunch-challenge-layout">
        <div class="lunch-challenge-stage">
          <Show
            when={session()}
            fallback={
              <div class="lunch-challenge-ready">
                <span class="lunch-challenge-sign">小满餐馆</span>
                <h2>{theme().title}</h2>
                <p>{theme().forecast}</p>
                <p>先在右侧安排分灶和排队规则。开门后，厨房会用真实时间营业。</p>
                <button
                  class="button button-primary"
                  type="button"
                  disabled={running()}
                  onClick={() => void compile(true)}
                >
                  {running() ? "正在运行规则…" : "运行 / 同种子复盘"}
                </button>
              </div>
            }
          >
            {(current) => (
              <>
                <div class="lunch-challenge-hud" aria-label="营业状态">
                  <strong>Wave {current().wave}</strong>
                  <Show
                    when={current().preset === "endless-rush"}
                    fallback={
                      <span>失单 / 晚送 {current().stats.lost + current().stats.late}</span>
                    }
                  >
                    <span class="lunch-challenge-reputation">
                      声誉 {Math.max(0, 3 - current().reputation)} / 3
                    </span>
                  </Show>
                  <span>准时 {current().stats.onTime}</span>
                  <span>连击 ×{current().state.combo}</span>
                </div>
                <div class={`lunch-challenge-phase is-${current().phase}`}>
                  <b>
                    {current().preset === "endless-rush"
                      ? PHASE_LABEL[current().phase]
                      : FINITE_PHASE_LABEL[current().phase]}
                  </b>
                  <span>
                    {current().ended
                      ? "打开失误卡片，回看关键现场"
                      : current().awaitingDecision
                        ? "时间已暂停 · 先安排下一波"
                        : `${(current().phaseTicksLeft / 10).toFixed(1)} 秒后切换 · 规则版本 ${current().rulesVersion}`}
                  </span>
                </div>
                <div class="rush-stage-frame lunch-challenge-scene">
                  <RushDiorama
                    challengeOnly
                    state={stageState}
                    started={() => true}
                    playing={() => playing() && !replay()}
                    automatic={() => true}
                    automation={{ intake: "auto", kitchen: "priority", delivery: "auto" }}
                    onAction={() => undefined}
                    selected={() => null}
                    onSelect={() => undefined}
                    eventPulse={pulses}
                    hitstop={() => false}
                  />
                </div>
                <div class="lunch-challenge-controls">
                  <button
                    class="button button-secondary"
                    type="button"
                    disabled={current().ended || !!replay() || current().awaitingDecision}
                    onClick={() => setPlaying(!playing())}
                  >
                    {playing() ? "暂停营业" : "继续营业"}
                  </button>
                  <button
                    class="button button-secondary"
                    type="button"
                    disabled={
                      playing() || current().ended || !!replay() || current().awaitingDecision
                    }
                    onClick={tick}
                  >
                    单步 0.1 秒
                  </button>
                  <span class="lunch-challenge-speed" aria-label="播放倍速">
                    <For each={[1, 2, 4] as const}>
                      {(rate) => (
                        <button
                          class="button button-secondary"
                          type="button"
                          aria-pressed={speed() === rate ? "true" : "false"}
                          onClick={() => setSpeed(rate)}
                        >
                          {rate}x
                        </button>
                      )}
                    </For>
                  </span>
                  <button
                    class="button button-secondary"
                    type="button"
                    disabled={running()}
                    onClick={() => void compile(true)}
                  >
                    同 seed 再开一局
                  </button>
                </div>
                <Show when={!current().ended && !replay()}>
                  <div class="lunch-challenge-rescue">
                    <b>
                      店长救场 · 剩余{" "}
                      {Math.max(0, 2 + current().upgrades.reserve - current().stats.rescueUses)} 次
                    </b>
                    <button
                      class="button button-secondary"
                      type="button"
                      disabled={
                        current().stats.rescueUses >= 2 + current().upgrades.reserve ||
                        !current().state.tickets.some((ticket) => ticket.status === "ready")
                      }
                      onClick={() => rescue("serve")}
                    >
                      亲自端一盘
                    </button>
                    <button
                      class="button button-secondary"
                      type="button"
                      disabled={current().stats.rescueUses >= 2 + current().upgrades.reserve}
                      onClick={() => rescue("soothe")}
                    >
                      安抚一桌
                    </button>
                  </div>
                </Show>
                <Show
                  when={
                    current().preset === "endless-rush" &&
                    !replay() &&
                    current().phase === "breather" &&
                    !current().ended &&
                    current().offerChosenWave !== current().wave
                  }
                >
                  <div class="lunch-challenge-offers" role="group" aria-label="波间经营选择">
                    <b>下一波怎么经营？时间已暂停，选好再继续。</b>
                    <button
                      class="button button-secondary"
                      type="button"
                      onClick={() => setSession(chooseChallengeOffer(current(), "group"))}
                    >
                      接团购 · 下波多 2 碗面，每碗准时奖励 100 分
                    </button>
                    <button
                      class="button button-secondary"
                      type="button"
                      onClick={() => setSession(chooseChallengeOffer(current(), "rest"))}
                    >
                      喘口气 · 恢复 1 格声誉
                    </button>
                  </div>
                </Show>
                <Show
                  when={
                    current().preset === "endless-rush" &&
                    !replay() &&
                    current().phase === "breather" &&
                    !current().ended &&
                    current().wave % 3 === 0 &&
                    current().upgradeChosenWave !== current().wave
                  }
                >
                  <div class="lunch-challenge-offers">
                    <b>厨房升级 · 三选一</b>
                    <button
                      class="button button-secondary"
                      type="button"
                      onClick={() => setSession(chooseChallengeUpgrade(current(), "runner"))}
                    >
                      跑堂快鞋 · 配送少 0.2 秒
                    </button>
                    <button
                      class="button button-secondary"
                      type="button"
                      onClick={() => setSession(chooseChallengeUpgrade(current(), "reserve"))}
                    >
                      救场储备 · 多 1 次救场
                    </button>
                    <button
                      class="button button-secondary"
                      type="button"
                      onClick={() => setSession(chooseChallengeUpgrade(current(), "calm"))}
                    >
                      暖心茶水 · 后续普通单多等 2 秒
                    </button>
                  </div>
                </Show>
                <Show when={current().awaitingDecision && !replay()}>
                  <div class="lunch-challenge-offers" role="group" aria-label="波间准备">
                    <b>第 {current().wave} 波休整</b>
                    <span>
                      {current().offerChosenWave === current().wave
                        ? current().nextGroup
                          ? "已接团购：下一波会多来 2 碗面。"
                          : "已选择喘口气：恢复 1 格声誉。"
                        : "先选团购奖励或恢复声誉。"}
                    </span>
                    <Show
                      when={
                        current().wave % 3 === 0 && current().upgradeChosenWave !== current().wave
                      }
                    >
                      <span>这一波还可选一次厨房升级。</span>
                    </Show>
                    <button
                      class="button button-primary"
                      type="button"
                      disabled={!canContinueChallengeWave(current()) || running()}
                      onClick={continueWave}
                    >
                      准备好了 · 继续下一波
                    </button>
                  </div>
                </Show>
                <p class="lunch-challenge-note" role="status">
                  {challengeWarning(current()) ?? note()}
                </p>
                <Show when={replay()}>
                  <div class="lunch-challenge-replay">
                    <b>关键现场回放 · {(stageState().tick / 10).toFixed(1)} 秒</b>
                    <input
                      aria-label="关键现场回放进度"
                      type="range"
                      min="0"
                      max={replay()!.length - 1}
                      value={replayIndex()}
                      onInput={(event) => setReplayIndex(Number(event.currentTarget.value))}
                    />
                    <button
                      class="button button-secondary"
                      type="button"
                      onClick={() => setReplay(null)}
                    >
                      返回当前营业
                    </button>
                  </div>
                </Show>
                <Show when={current().ended}>
                  <section class="lunch-challenge-summary" aria-label="挑战结算">
                    <h2>营业收档 · {THEMES[current().preset].title}</h2>
                    <p>同 seed：{current().seed}</p>
                    <p>{difference()}</p>
                    <p>
                      失单原因：堵灶 {current().failureCounts["stove-block"]} · 等待超时{" "}
                      {current().failureCounts.starvation} · 配送晚送{" "}
                      {current().failureCounts.delivery}
                      <Show when={previous()?.failureCounts}>
                        {" "}
                        （上一把：堵灶 {previous()!.failureCounts!["stove-block"]} · 等待超时{" "}
                        {previous()!.failureCounts!.starvation} · 配送晚送{" "}
                        {previous()!.failureCounts!.delivery}）
                      </Show>
                    </p>
                    <Show when={best()}>
                      {(record) => (
                        <p>
                          本机最佳：准时 {record().stats.onTime} 单 · 坚持{" "}
                          {(record().stats.elapsedTicks / 10).toFixed(1)} 秒
                        </p>
                      )}
                    </Show>
                    <div class="lunch-challenge-metrics">
                      <span>
                        <b>{(current().stats.elapsedTicks / 10).toFixed(1)}s</b>坚持时长
                      </span>
                      <span>
                        <b>{current().stats.completedWaves}</b>通过波次
                      </span>
                      <span>
                        <b>{current().stats.onTime}</b>准时单数
                      </span>
                      <span>
                        <b>{current().stats.throughput.toFixed(1)}</b>单 / 分钟
                      </span>
                      <span>
                        <b>{current().stats.maxQueue}</b>最大积压
                      </span>
                      <span>
                        <b>{(current().stats.p95WaitTicks / 10).toFixed(1)}s</b>P95 等待
                      </span>
                    </div>
                    <p>
                      {current().stats.rescueUses
                        ? `使用救场 ${current().stats.rescueUses} 次`
                        : "无救场完成"}{" "}
                      · 团购额外分 {current().stats.bonusScore}
                    </p>
                  </section>
                </Show>
                <Show when={current().diagnostics.length}>
                  <section class="lunch-challenge-diagnostics" aria-label="失单复盘">
                    <h3>哪一步出了问题？</h3>
                    <For each={current().diagnostics.slice(-4)}>
                      {(issue) => (
                        <button
                          class="button button-secondary"
                          type="button"
                          onClick={() => {
                            setPlaying(false);
                            setReplay(issue.trace);
                            setReplayIndex(0);
                          }}
                        >
                          {issue.message}
                          <span>回到出事前 {(issue.trace.length / 10).toFixed(1)} 秒</span>
                        </button>
                      )}
                    </For>
                  </section>
                </Show>
              </>
            )}
          </Show>
        </div>
        <aside class="lunch-challenge-tools" aria-label="挑战规则工具台">
          <h2>开店准备</h2>
          <p>已带入你在主线写的规则。也可以先试一版快道策略，再观察它的短板。</p>
          <button
            class="button button-secondary"
            type="button"
            disabled={running()}
            onClick={tryFastLane}
          >
            试试快道策略
          </button>
          <p>填入只改编辑器，不会重开或替换正在营业的规则。</p>
          <label class="field-select">
            挑战分布
            <select
              value={preset()}
              disabled={running()}
              onChange={(event) => setPreset(event.currentTarget.value as WavePreset)}
            >
              <For each={WAVE_PRESETS}>
                {(item) => (
                  <option value={item.id}>
                    {THEMES[item.id].title} · {item.title}
                  </option>
                )}
              </For>
            </select>
          </label>
          <label class="lunch-challenge-field">
            复盘种子
            <input
              value={seed()}
              maxlength={64}
              disabled={running()}
              onInput={(event) => setSeed(event.currentTarget.value)}
            />
          </label>
          <Show when={session()}>
            <p>
              当前营业：{THEMES[session()!.preset].title} · {session()!.seed}。这里的分布和 seed
              在重开后生效。
            </p>
          </Show>
          <p>相同分布和 seed 会遇到同一批客人。本机成绩只与自己的上一把比较。</p>
          <label class="lunch-challenge-field">
            <b>assign_stove · 分灶</b>
            <span>cook 是秒数：3 / 5 / 8</span>
          </label>
          <CodeEditor
            ariaLabel="压力挑战 assign_stove"
            value={assignCode()}
            disabled={running()}
            onChange={setAssignCode}
            height="200px"
          />
          <label class="lunch-challenge-field">
            <b>priority · 排队</b>
            <span>wait 0–30，cook 只区分长短</span>
          </label>
          <CodeEditor
            ariaLabel="压力挑战 priority"
            value={priorityCode()}
            disabled={running()}
            onChange={setPriorityCode}
            height="180px"
          />
          <button
            class="button button-primary"
            type="button"
            disabled={running()}
            onClick={() => void compile(true)}
          >
            {running() ? "正在运行规则…" : "运行 / 同种子复盘"}
          </button>
          <Show
            when={
              session() && !session()!.ended && session()!.preset === "endless-rush" && !replay()
            }
          >
            <button
              class="button button-secondary"
              type="button"
              disabled={running()}
              onClick={() => void compile(false)}
            >
              运行规则 · 下一波接班
            </button>
            <p>
              {session()!.pendingRules
                ? "新版已排班，将在下一波启用；当前波继续使用原规则。"
                : "编辑不会改变当前波；运行后在下一波切换规则快照。"}
            </p>
          </Show>
          <Show when={session() && !session()!.ended && session()!.preset !== "endless-rush"}>
            <p>本轮订单已固定。改完规则后点「运行 / 同种子复盘」，用同一批客人重开比较。</p>
          </Show>
          <Show when={error()}>
            <p class="test-error" role="alert">
              {error()}
            </p>
          </Show>
        </aside>
      </div>
    </section>
  );
}
