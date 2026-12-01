import type { JSX } from "@solidjs/web";

/**
 * Fixed primary actions on narrow screens. Wide screens keep the existing
 * inline action rows, so desktop layouts do not gain an extra toolbar.
 */
export function MobileActionBar(props: { children: JSX.Element; class?: string }) {
  return (
    <div class={`mobile-action-bar is-fixed${props.class ? ` ${props.class}` : ""}`}>
      <div class="mobile-action-bar-inner">{props.children}</div>
    </div>
  );
}
