import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";

export type MobileStickyPreviewProps = {

  label?: string;

  summary?: JSX.Element;
  children: JSX.Element;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  class?: string;
  contentClass?: string;
};

export function MobileStickyPreview(props: MobileStickyPreviewProps) {
  const [userExpanded, setUserExpanded] = createSignal<boolean | null>(null);
  const expanded = () => userExpanded() ?? props.defaultExpanded ?? false;
  const collapsible = () => props.collapsible ?? true;

  return (
    <section
      class={`mobile-sticky-preview${collapsible() ? "" : " is-static"}${
        props.class ? ` ${props.class}` : ""
      }`}
    >
      <div class="mobile-sticky-preview-sticky">
        <Show when={props.label || collapsible()}>
          <div class="mobile-sticky-preview-head">
            <span>{props.label}</span>
            <Show when={collapsible()}>
              <button
                aria-expanded={expanded() ? "true" : "false"}
                class="mobile-sticky-preview-toggle"
                onClick={() => setUserExpanded(!expanded())}
                type="button"
              >
                {expanded() ? "收起" : "展开"}
              </button>
            </Show>
          </div>
        </Show>
        <Show when={props.summary}>
          <div class="mobile-sticky-preview-summary">{props.summary}</div>
        </Show>
        <div
          class={`mobile-sticky-preview-content${expanded() || !collapsible() ? " is-expanded" : ""}${props.contentClass ? ` ${props.contentClass}` : ""}`}
        >
          {props.children}
        </div>
      </div>
    </section>
  );
}
