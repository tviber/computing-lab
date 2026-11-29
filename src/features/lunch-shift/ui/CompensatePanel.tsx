/** Stage 5 compensates the actual late or lost orders from the saved dinner run. */

import { Button } from "@ui-sdk/solid/button";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Disclosure } from "../../../shared/ui/Disclosure";
import { SegmentedPicker } from "../../../shared/ui/SegmentedPicker";
import {
  bestCompensation,
  checkCompensateTable,
  COMPENSATE_CHOICES,
  COMPENSATE_PASS_REVIEWS,
  COMPENSATE_PASS_SPEND,
  COMPENSATE_SNACK_COST,
  COMPENSATE_TABLE_SIZE,
  compensateCost,
  compensateIndex,
  compensateLateOrders,
  evaluateCompensation,
  MENU_PRICES,
  REVIEW_RISK,
  REVIEW_RISK_TIERS,
  reviewRisk,
  type CompensateLateOrder,
} from "../domain/compensate.ts";
import type { CompensateDraft, LunchTestSummary } from "../domain/protocol.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import type { RushReport } from "../domain/rushGame.ts";
import { CodeEditor } from "./CodeEditor.tsx";
import { runCompensateTable } from "./pyodideRunner.ts";

export const COMPENSATE_STARTER = `def compensate(urgent, overtime, delivered, price):
    # 0 不补偿 / 1 送小食（2 元）/ 2 退款（送到的退一半，没送到的全退）
    if not delivered:
        return 2
    if overtime >= 4:
        return 1
    return 0
`;

/** The same fixed run everyone pays for — mirrors the judge. */
const lateOrders = compensateLateOrders();

const RISK_ROWS = REVIEW_RISK_TIERS.flatMap((tier) =>
  (["normal", "urgent"] as const).map((kind) => ({
    key: `${tier.key}-${kind}`,
    label: `${kind === "urgent" ? "加急" : "普通"} · ${tier.label}`,
    rates: REVIEW_RISK[tier.key][kind],
  })),
);
const COMPENSATE_CHOICE_VALUES = [0, 1, 2] as const;

const reviewsText = (points: number) => `${points / 100}`;
const reviewDeltaText = (current: number, baseline: number) => {
  const diff = (current - baseline) / 100;
  if (Math.abs(diff) < 0.005) return "差评不变";
  return diff < 0 ? `少 ${Math.abs(diff).toFixed(2)} 单差评` : `多 ${diff.toFixed(2)} 单差评`;
};
const spendDeltaText = (current: number, baseline: number) => {
  const diff = current - baseline;
  if (diff === 0) return "花费不变";
  return diff > 0 ? `多花 ${diff.toFixed(0)} 元` : `少花 ${Math.abs(diff).toFixed(0)} 元`;
};

function sampleLateOrders(orders: readonly CompensateLateOrder[]): CompensateLateOrder[] {
  const picked: CompensateLateOrder[] = [];
  const add = (predicate: (order: CompensateLateOrder) => boolean) => {
    const found = orders.find((order) => !picked.includes(order) && predicate(order));
    if (found) picked.push(found);
  };
  add((order) => order.delivered && order.overtime === 7 && order.price === 12);
  add((order) => !order.delivered && order.price === 22 && !order.urgent);
  add((order) => order.urgent && order.delivered && order.overtime === 1);
  for (const order of orders) {
    if (picked.length >= 3) break;
    if (!picked.includes(order)) picked.push(order);
  }
  return picked.slice(0, 3);
}

function TryoutBoard(props: { orders: readonly CompensateLateOrder[] }) {
  const samples = createMemo(() => sampleLateOrders(props.orders));
  const [choices, setChoices] = createSignal<Record<string, number>>({});
  const choiceOf = (id: string) => choices()[id] ?? 0;
  const setChoice = (id: string, value: number) =>
    setChoices((current) => ({ ...current, [id]: value }));

  const table = createMemo(() => {
    const result = new Array<number>(COMPENSATE_TABLE_SIZE).fill(0);
    for (const order of samples()) {
      result[compensateIndex(order.urgent, order.overtime, order.delivered, order.price)] =
        choiceOf(order.id);
    }
    return result;
  });
  const bill = createMemo(() => evaluateCompensation(props.orders, table()));
  const baseline = createMemo(() =>
    evaluateCompensation(props.orders, new Array<number>(COMPENSATE_TABLE_SIZE).fill(0)),
  );
  const untouched = () => Math.max(0, props.orders.length - samples().length);

  return (
    <section class="lunch-tryout">
      <p class="eyebrow">先手动试三张</p>
      <h2>这三张单，你会怎么补？</h2>
      <p>
        先给下面三张典型问题单选补偿；剩下 {untouched()}{" "}
        张暂时按“不补偿”算。每次切换都会重新算总数。
      </p>
      <div class="lunch-tryout-list">
        <For each={samples()}>
          {(order) => {
            const risk = () =>
              reviewRisk(order.urgent, order.overtime, order.delivered, choiceOf(order.id));
            const cost = () => compensateCost(order.delivered, order.price, choiceOf(order.id));
            const baseRisk = () => reviewRisk(order.urgent, order.overtime, order.delivered, 0);
            return (
              <article class="lunch-tryout-card">
                <div class="lunch-tryout-head">
                  <b>{order.id}</b>
                  <span>
                    {order.delivered ? `送到了，超时 ${order.overtime} 拍` : "没送到"} ·{" "}
                    {order.urgent ? "加急" : "普通"} · {order.price} 元
                  </span>
                </div>
                <SegmentedPicker
                  class="lunch-tryout-choices"
                  itemClass="lunch-tryout-choice"
                  label={`${order.id} 的补偿选择`}
                  onChange={(value) => setChoice(order.id, Number(value))}
                  options={COMPENSATE_CHOICE_VALUES.map((value) => ({
                    value: String(value),
                    label: COMPENSATE_CHOICES[value],
                  }))}
                  value={String(choiceOf(order.id))}
                />
                <p class="lunch-tryout-line">
                  差评率 {risk()}% · 这一单花 {cost()} 元
                </p>
                <Show when={choiceOf(order.id) > 0}>
                  <p class="lunch-tryout-delta">
                    比不补偿：{reviewDeltaText(risk(), baseRisk())}，{spendDeltaText(cost(), 0)}
                  </p>
                </Show>
              </article>
            );
          }}
        </For>
      </div>
      <div aria-label="试算结果" class="lunch-stat-row">
        <span>
          <b>{reviewsText(bill().badReviewPoints)}</b>
          预计差评（其余 {untouched()} 张按不补偿算）
        </span>
        <span>
          <b>{bill().spend}</b>
          补偿花费（元）
        </span>
        <Show when={Object.values(choices()).some((value) => value > 0)}>
          <span>
            <b>
              {reviewDeltaText(bill().badReviewPoints, baseline().badReviewPoints)}，
              {spendDeltaText(bill().spend, baseline().spend)}
            </b>
            和不补偿相比
          </span>
        </Show>
      </div>
      <p class="lunch-note">
        如果这些单都不补：预计差评 {reviewsText(baseline().badReviewPoints)} 单，花费 0 元。
      </p>
      <p class="lunch-note">差评数按概率折算，所以会出现小数。</p>
      <div class="submit-row">
        <Button class="button button-secondary" onClick={() => setChoices({})} type="button">
          把试算清空
        </Button>
        <span class="submit-note">这里只是试算，不会提交。</span>
      </div>
    </section>
  );
}

export function CompensatePanel(props: {
  draft: CompensateDraft;
  submitting: boolean;
  result: LunchTestSummary | null;
  submitted: boolean;
  orders?: readonly CompensateLateOrder[];
  runReport?: RushReport | null;
  onChange: (draft: CompensateDraft) => void;
  onSubmit: () => void;
}) {
  const [error, setError] = createSignal<string | null>(null);
  const [tableErrors, setTableErrors] = createSignal<string[]>([]);
  const [local, setLocal] = createSignal<ReturnType<typeof evaluateCompensation> | null>(null);
  const [running, setRunning] = createSignal(false);

  const source = () => (props.draft.code.trim() ? props.draft.code : COMPENSATE_STARTER);
  const ready = () => props.draft.compensate !== null;
  const latestOrders = () => props.orders ?? lateOrders;
  const usingRun = () => props.orders !== undefined;
  const orders = latestOrders;
  const best = createMemo(() => bestCompensation(orders()));
  createEffect(
    () => props.orders,
    (current) => {
      if (current !== undefined) setLocal(null);
    },
  );

  const judged = () => (props.result?.kind === "compensate" ? props.result : null);
  const shown = createMemo(() => {
    const l = local();
    if (l !== null) {
      return {
        badReviewPoints: l.badReviewPoints,
        spend: l.spend,
        bestReviewPoints: best().badReviewPoints,
        bestSpend: best().spend,
        orders: l.orders,
      };
    }
    return judged();
  });

  const run = async () => {
    setRunning(true);
    setError(null);
    setTableErrors([]);
    try {
      const code = source();
      const punct = describeFullWidthPunctuation(code);
      if (punct) throw new Error(punct);
      const raw = await runCompensateTable(code);
      const checked = checkCompensateTable(raw);
      if (checked.errors.length > 0 || checked.table === null) {
        setTableErrors(checked.errors);
        return;
      }
      setLocal(evaluateCompensation(orders(), checked.table));
      props.onChange({ code, compensate: checked.table });
    } catch (err) {
      setError(friendlyRunError(err instanceof Error ? err.message : String(err)));
    } finally {
      setRunning(false);
    }
  };

  return (
    <section class="lunch-challenge">
      <p>
        这轮排单已经定下，不能再改，只能处理已经出问题的订单。
        {usingRun()
          ? `下面这 ${orders().length} 张，是刚才晚市里真正超时或没送到的订单。`
          : `先在下面试算三张典型单，再写函数处理全部 ${orders().length} 张订单。`}
      </p>
      <Show when={props.runReport}>
        {(report) => (
          <div class="lunch-stat-row" role="status">
            <span>
              <b>{report().onTime}</b>准时
            </span>
            <span>
              <b>{report().late}</b>晚送
            </span>
            <span>
              <b>{report().lost}</b>离席
            </span>
            <span>
              <b>{report().mistakes}</b>错单
            </span>
          </div>
        )}
      </Show>
      <Show when={usingRun() && orders().length === 0}>
        <p class="lunch-note">
          这一轮没有超时或漏单，所以不用补偿。你的规则已经在出餐前把问题解决了。
        </p>
      </Show>
      <div class="lunch-params">
        <ul>
          <li>
            <code>compensate(urgent, overtime, delivered, price)</code> 每张单返回一个数：0 不补，1
            送小食（{COMPENSATE_SNACK_COST} 元），2 退款。
          </li>
          <li>
            送到了但超时，退款只退一半；没送到就全退。菜单价：
            {Object.entries(MENU_PRICES)
              .map(([dish, price]) => `${dish} ${price} 元`)
              .join("，")}
            。
          </li>
          <li>
            过关：预计差评 ≤ {reviewsText(COMPENSATE_PASS_REVIEWS)} 单，花费 ≤{" "}
            {COMPENSATE_PASS_SPEND} 元。没送到的单 overtime 可能是 0，先看 delivered 是不是 False。
          </li>
        </ul>
      </div>

      <Disclosure class="lunch-reference" summary="哪种情况最容易吃差评">
        <p class="lunch-note">同样的等待和补偿，加急顾客更容易给差评。</p>
        <div class="lunch-table-wrap">
          <table class="lunch-orders-table">
            <thead>
              <tr>
                <th>这张单的遭遇</th>
                <th>不补偿</th>
                <th>送小食</th>
                <th>退款</th>
              </tr>
            </thead>
            <tbody>
              <For each={RISK_ROWS}>
                {(row) => (
                  <tr>
                    <td>{row.label}</td>
                    <For each={row.rates}>{(rate) => <td>{rate}%</td>}</For>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Disclosure>

      <TryoutBoard orders={orders()} />

      <Disclosure class="lunch-reference" summary="查看全部问题单">
        <p class="lunch-note">函数每处理一张单，就会收到这几个值。</p>
        <div class="lunch-table-wrap">
          <table class="lunch-orders-table">
            <thead>
              <tr>
                <th>订单</th>
                <th>加急？</th>
                <th>送到了？</th>
                <th>超时几拍</th>
                <th>原价</th>
                <th>遭遇</th>
              </tr>
            </thead>
            <tbody>
              <For each={orders()}>
                {(order) => (
                  <tr>
                    <td>
                      <b>{order.id}</b>
                    </td>
                    <td>{order.urgent ? "True · 加急" : "False · 普通"}</td>
                    <td>{order.delivered ? "True · 送到了" : "False · 没送到"}</td>
                    <td>{order.overtime}</td>
                    <td>{order.price}</td>
                    <td>{order.delivered ? `送到了，超时 ${order.overtime} 拍` : "没送到"}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Disclosure>

      <CodeEditor
        ariaLabel="compensate 函数代码"
        disabled={props.submitted || running()}
        onChange={(code) => {
          setLocal(null);
          setTableErrors([]);
          props.onChange({ code, compensate: null });
        }}
        value={source()}
      />
      <div class="submit-row">
        <Button
          class="button button-secondary"
          disabled={running()}
          onClick={() => void run()}
          type="button"
        >
          {running() ? "正在算…" : "用这版规则算账"}
        </Button>
        <Button
          class="button button-primary"
          disabled={props.submitting || !ready()}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "正在提交…" : "提交补偿方案"}
        </Button>
        <Show when={!ready()}>
          <span class="submit-note">还没运行。先点“用这版规则算账”。</span>
        </Show>
      </div>

      <Show when={error()}>
        {(err) => (
          <p class="test-error" role="alert">
            {err()}
          </p>
        )}
      </Show>
      <Show when={tableErrors().length > 0}>
        <ul class="lunch-order-fix" role="alert">
          <For each={tableErrors()}>{(text) => <li>{text}</li>}</For>
        </ul>
      </Show>

      <Show when={shown()}>
        {(s) => (
          <section class="lunch-result" role="status">
            <p class="eyebrow">补偿结果</p>
            <div class="lunch-stat-row">
              <span>
                <b>{reviewsText(s().badReviewPoints)}</b>
                预计差评（单）
              </span>
              <span>
                <b>{s().spend}</b>
                补偿花费（元）
              </span>
              <Show when={props.submitted}>
                <span>
                  <b>
                    {reviewsText(s().bestReviewPoints)} / {s().bestSpend} 元
                  </b>
                  参考答案（过关后显示）
                </span>
              </Show>
            </div>
            <p class="lunch-note">差评数按概率折算，所以会出现小数。</p>
            <p
              class={
                s().badReviewPoints <= COMPENSATE_PASS_REVIEWS && s().spend <= COMPENSATE_PASS_SPEND
                  ? "lunch-feedback success"
                  : "lunch-feedback"
              }
            >
              {s().badReviewPoints <= COMPENSATE_PASS_REVIEWS && s().spend <= COMPENSATE_PASS_SPEND
                ? "差评没超 4 单，花费没超 70 元，这一版能过关。"
                : [
                    s().badReviewPoints <= COMPENSATE_PASS_REVIEWS
                      ? ""
                      : `预计差评 ${reviewsText(s().badReviewPoints)} 单，超过 ${reviewsText(COMPENSATE_PASS_REVIEWS)} 单上限`,
                    s().spend <= COMPENSATE_PASS_SPEND
                      ? ""
                      : `补偿花费 ${s().spend} 元，超过 ${COMPENSATE_PASS_SPEND} 元预算`,
                  ]
                    .filter(Boolean)
                    .join("；") + "。"}
            </p>
            <div class="lunch-table-wrap">
              <table class="lunch-orders-table">
                <thead>
                  <tr>
                    <th>订单</th>
                    <th>类型</th>
                    <th>遭遇</th>
                    <th>原价</th>
                    <th>怎么补</th>
                    <th>差评率</th>
                    <th>花费</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={s().orders ?? []}>
                    {(order) => (
                      <tr>
                        <td>
                          <b>{order.id}</b>
                        </td>
                        <td>{order.urgent ? "加急" : "普通"}</td>
                        <td>{order.delivered ? `送到了，超时 ${order.overtime} 拍` : "没送到"}</td>
                        <td>{order.price} 元</td>
                        <td>{COMPENSATE_CHOICES[order.choice] ?? order.choice}</td>
                        <td>{order.risk}%</td>
                        <td>{order.cost} 元</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </section>
        )}
      </Show>
    </section>
  );
}
