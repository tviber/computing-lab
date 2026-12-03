import { createSignal, For, onCleanup, Show } from "solid-js";
import { createEditorInsertion } from "../../../shared/ui/editorInsert";
import type { DeliveryDraft, LunchTestSummary, PrepDraft } from "../domain/protocol.ts";
import {
  checkDeliveryPairTable,
  checkDeliveryTable,
  DELIVERY_PAIR_STARTER_CODE,
  DELIVERY_STARTER_CODE,
} from "../domain/delivery.ts";
import { checkPrepTable, PREP_STARTER_CODE } from "../domain/prep.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import { runProductionRule } from "../runtime/pyodideRunner.ts";
import { DockActions, DockError, DockHeader } from "./AutomationDockParts.tsx";
import { CodeEditor } from "./CodeEditor.tsx";
import { TouchCodeChips } from "./TouchCodeChips.tsx";
import "./automationDock.css";

export type DeliveryMode = "single" | "pair";

type RuleMode = DeliveryMode | "prep";

const RULES = {
  single: {
    name: "pick_delivery",
    title: "哪一盘先送？",
    starter: DELIVERY_STARTER_CODE,
    controls: [
      "for order in ready_orders:",
      'order["time_left"]',
      'order["table_dist"]',
      "return None",
    ],
  },
  pair: {
    name: "pick_delivery_pair",
    title: "第二盘顺路吗？",
    starter: DELIVERY_PAIR_STARTER_CODE,
    controls: ["for order in ready_orders:", 'order["id"]', "abs(", "return []"],
  },
  prep: {
    name: "decide_prep",
    title: "现在该备哪道菜？",
    starter: PREP_STARTER_CODE,
    controls: [
      "for dish in recent_orders[-10:]:",
      "counts = {}",
      "counts.get(dish, 0)",
      "return None",
    ],
  },
} as const;

type EditorProps = {
  mode: RuleMode;
  code: string;
  ready: boolean;
  submitting: boolean;
  canSubmit: boolean;
  onEdit: (code: string) => void;
  onRun: (code: string) => Promise<() => void>;
  onSubmit: () => void;
};

function ProductionEditor(props: EditorProps) {
  const config = () => RULES[props.mode];
  const [running, setRunning] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const insertion = createEditorInsertion();
  const source = () => props.code || config().starter;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });

  const run = async () => {
    if (running()) return;
    setRunning(true);
    setError(null);
    const code = source();
    try {
      const punctuation = describeFullWidthPunctuation(code);
      if (punctuation) throw new Error(punctuation);
      const apply = await props.onRun(code);
      if (!disposed && code === source()) apply();
    } catch (failure) {
      if (!disposed)
        setError(friendlyRunError(failure instanceof Error ? failure.message : String(failure)));
    } finally {
      if (!disposed) setRunning(false);
    }
  };

  return (
    <section class="lunch-dock" aria-label={config().title}>
      <DockHeader
        eyebrow={props.mode === "prep" ? "半成品备料" : "出餐口规则"}
        title={config().title}
        idleLabel="还没运行"
        ready={props.ready}
        readyLabel="回放已更新"
      />
      <Show when={props.mode === "single"}>
        <p class="lunch-dock-copy">
          每张小票都有 <code>id</code>、<code>urgent</code>、<code>time_left</code>（剩余秒数）和{" "}
          <code>table_dist</code>（从出餐口走到桌边的秒数）。正好走到超时点也算晚。
        </p>
        <p class="lunch-dock-copy lunch-dock-returnref">
          在赶得上的单里，按剩余时间短、加急、近桌、先出锅的顺序比较。返回订单 <code>id</code> 或{" "}
          <code>None</code>。
        </p>
      </Show>
      <Show when={props.mode === "pair"}>
        <p class="lunch-dock-copy">
          第一盘仍按单盘规则。两桌沿同一条走廊，最多相隔 1 秒。第二盘的到达时刻 = 走到第一桌的时间 +
          两桌之间的时间，而且要早于第二盘超时。
        </p>
        <p class="lunch-dock-copy lunch-dock-returnref">
          从能顺路准时送达的订单里，按单盘的优先级挑第二盘。按送达顺序返回两个 <code>id</code>
          ；找不到搭伴就只返回一盘，无单可送就返回 <code>[]</code>。
        </p>
      </Show>
      <Show when={props.mode === "prep"}>
        <p class="lunch-dock-copy">
          <code>recent_orders</code> 是菜名列表，最新的在末尾。<code>warming_rack</code> 每项有菜名{" "}
          <code>dish</code> 和已保温的秒数 <code>age</code>。满 15 秒报废，不占三格容量。
        </p>
        <p class="lunch-dock-copy lunch-dock-returnref">
          最近 10
          单里，选出现至少两次、次数最多且架上没有的菜。同频选最近点过的。返回菜名字符串，满架或没有合适的菜时返回{" "}
          <code>None</code>。
        </p>
      </Show>
      <TouchCodeChips
        items={config().controls}
        label="规则快捷插入"
        onInsert={insertion.insertLine}
      />
      <CodeEditor
        ariaLabel={`${config().name} 函数代码`}
        disabled={running() || props.submitting}
        insertRequest={insertion.request()}
        value={source()}
        onChange={(code) => {
          setError(null);
          props.onEdit(code);
        }}
      />
      <DockActions
        canSubmit={props.canSubmit && !running()}
        onRun={() => void run()}
        onSubmit={props.onSubmit}
        runLabel="运行这版规则"
        running={running()}
        submitting={props.submitting}
      />
      <DockError message={error()} />
    </section>
  );
}

function ProductionFeedback(props: {
  score: number;
  total: number;
  passed: boolean;
  title: string;
  misses: readonly { id: string; title: string; passed: boolean }[];
}) {
  return (
    <div role="status" class={props.passed ? "lunch-feedback success" : "lunch-feedback"}>
      <p>
        {props.title} · {props.score} / {props.total} 个情境正确
      </p>
      <Show when={!props.passed}>
        <p>回放里再看这些情境：</p>
        <ul>
          <For each={props.misses.filter((row) => !row.passed)}>
            {(row) => <li>{row.title}</li>}
          </For>
        </ul>
      </Show>
    </div>
  );
}

export function DeliveryRuleDock(props: {
  mode: DeliveryMode;
  passed: boolean;
  draft: DeliveryDraft;
  result: LunchTestSummary | null | undefined;
  submitting: boolean;
  onMode: (mode: DeliveryMode) => void;
  onChange: (draft: DeliveryDraft) => void;
  onSubmit: () => void;
  onNext: () => void;
}) {
  const result = () => (props.result?.kind === "delivery" ? props.result : undefined);
  return (
    <section class="lunch-dock" aria-label="送餐规则">
      <div class="lunch-dock-actions" role="group" aria-label="托盘模式">
        <button
          class={props.mode === "single" ? "button button-primary" : "button button-secondary"}
          aria-pressed={props.mode === "single" ? "true" : "false"}
          disabled={props.submitting}
          type="button"
          onClick={() => props.onMode("single")}
        >
          单盘
        </button>
        <button
          class={props.mode === "pair" ? "button button-primary" : "button button-secondary"}
          aria-pressed={props.mode === "pair" ? "true" : "false"}
          disabled={!props.passed || props.submitting}
          type="button"
          onClick={() => props.onMode("pair")}
        >
          双盘进阶
        </button>
      </div>
      <Show when={!props.passed}>
        <p class="lunch-dock-note">通过单盘判题后解锁双盘托盘。</p>
      </Show>
      <Show when={props.mode === "pair" && props.draft.delivery === null}>
        <p class="lunch-dock-note">单盘代码改过了。先回单盘重新运行，再提交双盘。</p>
      </Show>
      <Show when={props.mode} keyed>
        {(mode) => (
          <ProductionEditor
            mode={mode}
            code={mode === "single" ? props.draft.code : props.draft.pairCode}
            ready={mode === "single" ? props.draft.delivery !== null : props.draft.pair !== null}
            submitting={props.submitting}
            canSubmit={
              props.draft.delivery !== null && (mode === "single" || props.draft.pair !== null)
            }
            onEdit={(code) =>
              props.onChange(
                mode === "single"
                  ? { ...props.draft, code, delivery: null }
                  : { ...props.draft, pairCode: code, pair: null },
              )
            }
            onRun={async (code) => {
              if (mode === "single") {
                const check = checkDeliveryTable(await runProductionRule("pick_delivery", code));
                if (!check.table) throw new Error(check.error ?? "单盘规则没有产生有效结果。");
                return () => props.onChange({ ...props.draft, code, delivery: check.table });
              }
              const check = checkDeliveryPairTable(
                await runProductionRule("pick_delivery_pair", code),
              );
              if (!check.table) throw new Error(check.error ?? "双盘规则没有产生有效结果。");
              return () => props.onChange({ ...props.draft, pairCode: code, pair: check.table });
            }}
            onSubmit={props.onSubmit}
          />
        )}
      </Show>
      <Show when={result()}>
        {(summary) => (
          <Show
            when={props.mode === "single"}
            fallback={
              <Show when={summary().pairScore !== null}>
                <ProductionFeedback
                  score={summary().pairScore ?? 0}
                  total={summary().pairTotal}
                  passed={Boolean(summary().pairPassed)}
                  title={summary().pairPassed ? "双盘进阶通过" : "双盘还差一点"}
                  misses={summary().pairRows ?? []}
                />
              </Show>
            }
          >
            <ProductionFeedback
              score={summary().score}
              total={summary().total}
              passed={summary().passed}
              title={summary().passed ? "单盘通过" : "单盘还差一点"}
              misses={summary().rows}
            />
          </Show>
        )}
      </Show>
      <Show when={props.passed}>
        <div class="lunch-dock-actions">
          <button class="button button-secondary" onClick={props.onNext} type="button">
            进入第 6 关
          </button>
        </div>
      </Show>
    </section>
  );
}

export function PrepRuleDock(props: {
  draft: PrepDraft;
  result: LunchTestSummary | null | undefined;
  submitting: boolean;
  onChange: (draft: PrepDraft) => void;
  onSubmit: () => void;
}) {
  const result = () => (props.result?.kind === "prep" ? props.result : undefined);
  return (
    <>
      <ProductionEditor
        mode="prep"
        code={props.draft.code}
        ready={props.draft.prep !== null}
        submitting={props.submitting}
        canSubmit={props.draft.prep !== null}
        onEdit={(code) => props.onChange({ code, prep: null })}
        onRun={async (code) => {
          const check = checkPrepTable(await runProductionRule("decide_prep", code));
          if (!check.table) throw new Error(check.error ?? "备料规则没有产生有效结果。");
          return () => props.onChange({ code, prep: check.table });
        }}
        onSubmit={props.onSubmit}
      />
      <Show when={result()}>
        {(summary) => (
          <ProductionFeedback
            score={summary().score}
            total={summary().total}
            passed={summary().passed}
            title={summary().passed ? "备料规则通过" : "备料还差一点"}
            misses={summary().rows}
          />
        )}
      </Show>
    </>
  );
}
