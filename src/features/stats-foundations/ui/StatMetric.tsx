import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

export function StatMetric(props: {
  label: JSX.Element;
  value: JSX.Element;
  sub?: JSX.Element;
  compactSub?: JSX.Element;
  good?: boolean;
  mono?: boolean;
}) {
  return (
    <div class={`sf-metric-card${props.good ? " is-good" : ""}`}>
      <span class="sf-metric-label">{props.label}</span>
      <strong class={`sf-metric-value${props.mono ? " sf-mono" : ""}`}>{props.value}</strong>
      <Show when={props.sub}>
        <span class="sf-metric-sub">{props.sub}</span>
      </Show>
      <Show when={props.compactSub}>
        <span class="sf-metric-sub sf-metric-compact">{props.compactSub}</span>
      </Show>
    </div>
  );
}
