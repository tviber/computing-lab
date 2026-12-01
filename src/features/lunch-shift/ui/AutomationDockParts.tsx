import { Button } from "@ui-sdk/solid/button";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

export function DockHeader(props: {
  eyebrow: string;
  title: string;
  ready: boolean;
  readyLabel: string;
  idleLabel: string;
}) {
  return (
    <header class="lunch-dock-head">
      <div>
        <p class="eyebrow">{props.eyebrow}</p>
        <h2>{props.title}</h2>
      </div>
      <span class={`lunch-dock-state${props.ready ? " is-ready" : ""}`}>
        {props.ready ? props.readyLabel : props.idleLabel}
      </span>
    </header>
  );
}

export function DockActions(props: {
  running: boolean;
  submitting: boolean;
  canSubmit: boolean;
  runLabel: string;
  note?: JSX.Element;
  onRun: () => void;
  onSubmit: () => void;
}) {
  return (
    <div class="lunch-dock-actions">
      <Button
        class="button button-secondary"
        disabled={props.running}
        onClick={() => props.onRun()}
        type="button"
      >
        {props.running ? "正在运行…" : props.runLabel}
      </Button>
      <Button
        class="button button-primary"
        disabled={props.submitting || !props.canSubmit}
        onClick={() => props.onSubmit()}
        type="button"
      >
        {props.submitting ? "正在提交…" : "提交判题"}
      </Button>
      <Show when={props.note}>
        <span class="lunch-dock-note">{props.note}</span>
      </Show>
    </div>
  );
}

export function DockError(props: { message: string | null }) {
  return (
    <Show when={props.message}>
      {(message) => (
        <p class="test-error" role="alert">
          {message()}
        </p>
      )}
    </Show>
  );
}
