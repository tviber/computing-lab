import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import {
  DELIVERY_CASES,
  DELIVERY_PAIR_CASES,
  deliveryTrip,
  type DeliveryChoice,
  type DeliveryOrder,
  type DeliveryPairChoice,
} from "../domain/delivery.ts";
import { DIORAMA_FRAMES } from "./dioramaFrames.ts";
import "./deliveryStageScene.css";

const ASSETS = `${import.meta.env.BASE_URL}assets/lunch-shift`;
const DISHES = [
  { name: "牛肉面", image: "noodle.png" },
  { name: "蛋炒饭", image: "friedrice.png" },
  { name: "鸡腿饭", image: "chicken.png" },
] as const;

const seconds = (time: number) => `${time.toFixed(1)} 秒`;

type DeliverySceneProps = {
  mode: "single" | "pair";
  delivery: DeliveryChoice[] | null;
  pair: DeliveryPairChoice[] | null;
};

function DeliveryTicket(props: {
  order: DeliveryOrder;
  index: number;
  clock: number;
  status: string;
}) {
  const dish = () => DISHES[props.index % DISHES.length]!;
  return (
    <li class="delivery-ticket" data-status={props.status}>
      <div class="delivery-ticket-topline">
        <span class="delivery-ticket-id">{props.order.id} 桌</span>
        <span class="delivery-ticket-kind" data-urgent={props.order.urgent}>
          {props.order.urgent ? "加急" : "普通"}
        </span>
      </div>
      <div class="delivery-ticket-dish">
        <img src={`${ASSETS}/${dish().image}`} alt="" width="200" height="200" />
        <strong>{dish().name}</strong>
      </div>
      <dl class="delivery-ticket-times">
        <div>
          <dt>剩余</dt>
          <dd>{seconds(Math.max(0, props.order.time_left - props.clock))}</dd>
        </div>
        <div>
          <dt>走到桌边</dt>
          <dd>{seconds(props.order.table_dist)}</dd>
        </div>
      </dl>
      <p class="delivery-ticket-status">{props.status}</p>
    </li>
  );
}

function DeliveryReplay(props: DeliverySceneProps) {
  const [caseIndex, setCaseIndex] = createSignal(0);
  const [source, setSource] = createSignal<"baseline" | "student">("baseline");
  const [step, setStep] = createSignal(0);
  const cases = () => (props.mode === "pair" ? DELIVERY_PAIR_CASES : DELIVERY_CASES);
  const scene = () => cases()[caseIndex()]!;
  const table = () => (props.mode === "pair" ? props.pair : props.delivery);
  createEffect(table, (value) => {
    setSource(value === null ? "baseline" : "student");
    setStep(0);
  });

  const selectedIds = () => {
    if (source() === "student") {
      if (props.mode === "pair") return props.pair?.[caseIndex()] ?? [];
      const id = props.delivery?.[caseIndex()];
      return id ? [id] : [];
    }
    const firstOut = scene().readyOrders[0];
    return firstOut ? [firstOut.id] : [];
  };
  const trip = createMemo(() => deliveryTrip(scene().readyOrders, selectedIds()));
  const lastStep = () => trip().stops.length + 1;
  const returned = () => step() === lastStep() && trip().stops.length > 0;
  const reached = () => trip().stops.slice(0, step());
  const clock = () => (returned() ? trip().returnAt : (reached().at(-1)?.at ?? 0));
  const status = (order: DeliveryOrder) => {
    const stop = reached().find(({ id }) => id === order.id);
    if (stop) return stop.onTime ? "已准时送到" : "已晚送";
    if (order.time_left <= clock()) return "已超时";
    if (step() > 0 && selectedIds().includes(order.id)) return "托盘上";
    return "出餐口待送";
  };
  const stepText = () => {
    if (step() === 0) {
      if (scene().readyOrders.length === 0) return "出餐口没有订单。";
      return "小票按出锅顺序摆放。点「下一步」，看看跑堂怎么走。";
    }
    if (trip().stops.length === 0) return "本次没有派送，跑堂留在出餐口。";
    if (returned()) {
      const expired = trip().expires;
      return expired.length
        ? `${seconds(clock())} 回到出餐口。${expired.map((id) => `${id} 桌`).join("、")} 已超时。`
        : `${seconds(clock())} 回到出餐口，未出发的订单仍可重新派单。`;
    }
    const stop = reached().at(-1)!;
    return `${seconds(stop.at)} 抵达 ${stop.id} 桌，${stop.onTime ? "准时送到。" : "点单已超时。"}`;
  };
  const moveCase = (offset: number) => {
    setStep(0);
    setCaseIndex((index) => index + offset);
  };
  const chooseSource = (next: "baseline" | "student") => {
    if (source() === next) return;
    setStep(0);
    setSource(next);
  };

  return (
    <article class="delivery-replay" aria-label="跑堂送餐回放">
      <header class="delivery-header">
        <div class="delivery-heading">
          <p>{props.mode === "pair" ? "双盘托盘" : "单盘托盘"} · 送餐回放</p>
          <h2>{scene().title}</h2>
        </div>
        <nav class="delivery-case-nav" aria-label="选择送餐情境">
          <button
            class="button button-secondary"
            type="button"
            disabled={caseIndex() === 0}
            onClick={() => moveCase(-1)}
          >
            上一情境
          </button>
          <span aria-live="polite">
            {caseIndex() + 1} / {cases().length}
          </span>
          <button
            class="button button-secondary"
            type="button"
            disabled={caseIndex() === cases().length - 1}
            onClick={() => moveCase(1)}
          >
            下一情境
          </button>
        </nav>
      </header>

      <Show
        when={scene().readyOrders.length > 0}
        fallback={<p class="delivery-empty">出餐口没有待送的小票。</p>}
      >
        <ul class="delivery-tickets" aria-label="出餐口小票">
          <For each={scene().readyOrders}>
            {(order, index) => (
              <DeliveryTicket
                order={order}
                index={index()}
                clock={clock()}
                status={status(order)}
              />
            )}
          </For>
        </ul>
      </Show>

      <section class="delivery-route" aria-label="这一趟的送餐顺序">
        <div class="delivery-route-intro">
          <div>
            <h3>跑堂路线</h3>
            <p>起点和终点都是出餐口。送达时刻须早于菜品超时。</p>
          </div>
          <img
            class="delivery-runner"
            src={DIORAMA_FRAMES.runner[0]}
            alt=""
            width="512"
            height="512"
          />
        </div>
        <Show when={step() > 0 && trip().stops.length > 0}>
          <ol class="delivery-route-track" aria-label="已走过的站点">
            <li>
              <strong>出发</strong>
              <span>{seconds(0)}</span>
            </li>
            <For each={reached()}>
              {(stop) => (
                <li class={stop.onTime ? "is-on-time" : "is-late"}>
                  <strong>{stop.id} 桌</strong>
                  <span>{seconds(stop.at)}</span>
                </li>
              )}
            </For>
            <Show when={returned()}>
              <li>
                <strong>回出餐口</strong>
                <span>{seconds(trip().returnAt)}</span>
              </li>
            </Show>
          </ol>
        </Show>
        <p class="delivery-step-text" role="status">
          {stepText()}
        </p>
      </section>

      <div class="delivery-actions">
        <div class="delivery-source" role="group" aria-label="选择回放规则">
          <button
            class="button button-secondary"
            aria-pressed={source() === "baseline" ? "true" : "false"}
            onClick={() => chooseSource("baseline")}
            type="button"
          >
            默认：先出锅先送
          </button>
          <button
            class="button button-secondary"
            aria-pressed={source() === "student" ? "true" : "false"}
            disabled={table() === null}
            onClick={() => chooseSource("student")}
            type="button"
          >
            我的规则
          </button>
        </div>
        <div class="delivery-replay-actions">
          <button
            class="button button-secondary"
            disabled={step() === 0}
            onClick={() => setStep(0)}
            type="button"
          >
            重置回放
          </button>
          <button
            class="button button-primary"
            disabled={step() >= lastStep()}
            onClick={() => setStep((index) => index + 1)}
            type="button"
          >
            下一步
          </button>
        </div>
      </div>
    </article>
  );
}

export function DeliveryStageScene(props: DeliverySceneProps) {
  return (
    <Show when={props.mode} keyed>
      {(mode) => <DeliveryReplay mode={mode} delivery={props.delivery} pair={props.pair} />}
    </Show>
  );
}
