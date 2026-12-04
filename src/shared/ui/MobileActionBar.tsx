import type { JSX } from "@solidjs/web";

export function MobileActionBar(props: { children: JSX.Element; class?: string }) {
  return (
    <div class={`mobile-action-bar is-fixed${props.class ? ` ${props.class}` : ""}`}>
      <div class="mobile-action-bar-inner">{props.children}</div>
    </div>
  );
}
