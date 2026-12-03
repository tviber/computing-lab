import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { DISHES } from "../domain/contracts.ts";
import {
  PREP_CAPACITY,
  PREP_CASES,
  PREP_TTL,
  prepCounts,
  replayPrep,
  type PrepChoice,
  type PrepDish,
  type PrepReplayStep,
} from "../domain/prep.ts";
import { DIORAMA_FRAMES } from "./dioramaFrames.ts";
import "./prepStageScene.css";

const ASSET_BASE = `${import.meta.env.BASE_URL}assets/lunch-shift`;
const DISH_IMAGE: Record<PrepDish, string> = {
  牛肉面: `${ASSET_BASE}/noodle.png`,
  鸡腿饭: `${ASSET_BASE}/chicken.png`,
  蛋炒饭: `${ASSET_BASE}/friedrice.png`,
};

const SLOT_NUMBERS = Array.from({ length: PREP_CAPACITY }, (_, index) => index);

function decisionLabel(step: Extract<PrepReplayStep, { kind: "decision" }>, hasRule: boolean) {
  if (!hasRule) return "对照组：维持原有存货";
  switch (step.outcome) {
    case "waiting":
      return "暂不备料 · None";
    case "stocked":
      return `放入保温架 · ${step.picked}`;
    case "full":
      return `保温架已满，无法放入${step.picked}`;
    case "duplicate":
      return `保温架已有${step.picked}，跳过重复备料`;
  }
}

export function PrepStageScene(props: { prep: PrepChoice[] | null }) {
  const [scenarioIndex, setScenarioIndex] = createSignal(0);
  const [stepIndex, setStepIndex] = createSignal(-1);
  const scenario = () => PREP_CASES[scenarioIndex()]!;
  const counts = createMemo(() => prepCounts(scenario().recentOrders));
  const reference = createMemo(() => replayPrep(scenario(), null));
  const replay = createMemo(() =>
    props.prep === null ? reference() : replayPrep(scenario(), props.prep[scenarioIndex()] ?? null),
  );
  const step = () => replay().steps[stepIndex()];
  const baselineStep = () => reference().steps[stepIndex()];

  createEffect(
    () => props.prep,
    () => {
      setStepIndex(-1);
    },
  );

  const changeScenario = (offset: number) => {
    setScenarioIndex((index) => index + offset);
    setStepIndex(-1);
  };

  return (
    <section aria-label="备料回放" class="lunch-prep-scene">
      <header class="lunch-prep-scene-head">
        <div>
          <span class="lunch-prep-scene-kicker">后厨 · 备料台</span>
          <h2>{scenario().title}</h2>
          <p>
            {props.prep === null
              ? "先看无预热对照，运行代码可回放你的选择。"
              : "正在回放你的备料规则。"}
          </p>
        </div>
        <img alt="" src={DIORAMA_FRAMES.chef[0]} width="80" height="80" />
      </header>

      <div class="lunch-prep-scene-main">
        <div class="lunch-prep-scene-row">
          <h3>保温架</h3>
          <p>保温满 {PREP_TTL} 秒即过期</p>
        </div>
        <ol aria-label="保温架的三个格位" class="lunch-prep-rack">
          <For each={SLOT_NUMBERS}>
            {(index) => {
              const slot = () => (step()?.rack ?? scenario().warmingRack)[index];
              return (
                <li class="lunch-prep-slot" data-expired={(slot()?.age ?? 0) >= PREP_TTL}>
                  <span class="lunch-prep-slot-number">{index + 1} 号格</span>
                  <Show when={slot()} fallback={<span class="lunch-prep-slot-empty">空格</span>}>
                    {(item) => (
                      <>
                        <img alt="" src={DISH_IMAGE[item().dish]} width="52" height="52" />
                        <strong>{item().dish}</strong>
                        <span>
                          {item().age >= PREP_TTL ? "已过期" : `剩 ${PREP_TTL - item().age} 秒`}
                        </span>
                      </>
                    )}
                  </Show>
                </li>
              );
            }}
          </For>
        </ol>

        <div class="lunch-prep-scene-orders">
          <div class="lunch-prep-scene-row">
            <h3>最近 {scenario().recentOrders.length} 单</h3>
            <p>旧 → 新</p>
          </div>
          <ol class="lunch-prep-order-strip" aria-label="近期订单，从旧到新">
            <For each={scenario().recentOrders}>{(dish) => <li>{dish}</li>}</For>
          </ol>
          <ul class="lunch-prep-order-counts" aria-label="各菜品点单次数">
            <For each={DISHES}>
              {(dish) => (
                <li>
                  {dish} <strong>{counts()[dish]}</strong> 单
                </li>
              )}
            </For>
          </ul>
        </div>

        <div class="lunch-prep-readout" role="status">
          <Show when={step()} fallback={<p>接下来先决定要不要备料，再看新单到来后的出餐时间。</p>}>
            {(current) => {
              const eventLabel = () => {
                const snapshot = current();
                return snapshot.kind === "decision" ? "决定备料" : `客人点了${snapshot.dish}`;
              };
              const resultLabel = () => {
                const snapshot = current();
                if (snapshot.kind === "decision")
                  return decisionLabel(snapshot, props.prep !== null);
                return `${snapshot.hit ? "命中备料" : "现煮"} · ${snapshot.cook} 秒出餐`;
              };
              const savedSeconds = () => {
                const snapshot = current();
                const baseline = baselineStep();
                return snapshot.kind === "order" && baseline?.kind === "order"
                  ? baseline.cook - snapshot.cook
                  : 0;
              };
              return (
                <>
                  <p class="lunch-prep-readout-time">
                    {current().at} 秒 · {eventLabel()}
                  </p>
                  <strong>{resultLabel()}</strong>
                  <Show when={savedSeconds() > 0}>
                    <p>较无预热节省 {savedSeconds()} 秒</p>
                  </Show>
                  <Show when={current().expired.length > 0}>
                    <p class="lunch-prep-readout-waste">过期报废：{current().expired.join("、")}</p>
                  </Show>
                </>
              );
            }}
          </Show>
          <Show when={stepIndex() === replay().steps.length - 1}>
            <p class="lunch-prep-score">
              回放得分 <strong>{reference().seconds - replay().seconds - replay().wasted}</strong>{" "}
              分 （节省 {reference().seconds - replay().seconds} 秒 − 报废 {replay().wasted} 份）
            </p>
          </Show>
        </div>
      </div>

      <footer class="lunch-prep-scene-controls">
        <div class="lunch-prep-nav-group" role="group" aria-label="场景切换">
          <button
            class="button button-secondary"
            disabled={scenarioIndex() === 0}
            onClick={() => changeScenario(-1)}
            type="button"
          >
            上个场景
          </button>
          <span>
            {scenarioIndex() + 1} / {PREP_CASES.length}
          </span>
          <button
            class="button button-secondary"
            disabled={scenarioIndex() + 1 === PREP_CASES.length}
            onClick={() => changeScenario(1)}
            type="button"
          >
            下个场景
          </button>
        </div>
        <div class="lunch-prep-nav-group" role="group" aria-label="回放步进">
          <button
            class="button button-secondary"
            disabled={stepIndex() < 0}
            onClick={() => setStepIndex((index) => index - 1)}
            type="button"
          >
            上一步
          </button>
          <button
            class="button button-primary"
            disabled={stepIndex() + 1 >= replay().steps.length}
            onClick={() => setStepIndex((index) => index + 1)}
            type="button"
          >
            下一步
          </button>
        </div>
      </footer>
    </section>
  );
}
