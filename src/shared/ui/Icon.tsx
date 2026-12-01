import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

/**
 * Outline glyphs: `stroke: currentColor` on a 24×24 viewBox, scaled by `size`.
 * These are the general-purpose UI icons.
 */
export type StrokeIconName =
  | "arrow-right"
  | "check"
  | "chevron-down"
  | "chevron-left"
  | "chevron-right"
  | "chevron-up"
  | "circle"
  | "copy"
  | "lock"
  | "panel-left"
  | "panel-left-close"
  | "panel-left-open"
  | "pencil"
  | "rotate-ccw"
  | "user"
  | "warning"
  | "x";

/**
 * Filled glyphs: `fill: currentColor`, no stroke. Icons that mimic real device
 * chrome live here because Apple draws status-bar symbols solid, and an outlined
 * stand-in reads as a generic UI icon instead of a phone.
 */
export type SolidIconName = "battery" | "signal" | "wifi";

/** Every icon name the shared set can render. */
export type IconName = StrokeIconName | SolidIconName;

const STROKE_PATHS: Record<StrokeIconName, () => JSX.Element> = {
  "arrow-right": () => (
    <>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </>
  ),
  check: () => <path d="M4 12l5 5L20 7" />,
  "chevron-down": () => <path d="M6 9l6 6 6-6" />,
  "chevron-left": () => <path d="M15 18l-6-6 6-6" />,
  "chevron-right": () => <path d="M9 18l6-6-6-6" />,
  "chevron-up": () => <path d="M6 15l6-6 6 6" />,
  circle: () => <circle cx="12" cy="12" r="8" />,
  copy: () => (
    <>
      <rect height="13" rx="2" width="13" x="9" y="9" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  lock: () => (
    <>
      <rect height="10" rx="2" width="16" x="4" y="11" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  "panel-left": () => (
    <>
      <rect height="16" rx="3" width="18" x="3" y="4" />
      <path d="M9 4v16" />
    </>
  ),
  "panel-left-close": () => (
    <>
      <rect height="18" rx="2" width="18" x="3" y="3" />
      <path d="M9 3v18m10-12-3 3 3 3" />
    </>
  ),
  "panel-left-open": () => (
    <>
      <rect height="18" rx="2" width="18" x="3" y="3" />
      <path d="M9 3v18m6-12 3 3-3 3" />
    </>
  ),
  pencil: () => (
    <>
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      <path d="m15 5 4 4" />
    </>
  ),
  "rotate-ccw": () => (
    <>
      <path d="M3 11a9 9 0 1 1 2 7" />
      <path d="M3 4v7h7" />
    </>
  ),
  user: () => (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
    </>
  ),
  warning: () => (
    <>
      <path d="M21.7 18 13.4 4.6a1.6 1.6 0 0 0-2.8 0L2.3 18A1.6 1.6 0 0 0 3.7 20.6h16.6A1.6 1.6 0 0 0 21.7 18Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </>
  ),
  x: () => <path d="M18 6 6 18M6 6l12 12" />,
};

const SOLID_PATHS: Record<SolidIconName, () => JSX.Element> = {
  /** Four signal bars, bottom-aligned with growing height, like the iOS glyph. */
  signal: () => (
    <>
      <rect height="5.5" rx="1.4" width="3.8" x="1.5" y="15" />
      <rect height="8.5" rx="1.4" width="3.8" x="7" y="12" />
      <rect height="12" rx="1.4" width="3.8" x="12.5" y="8.5" />
      <rect height="15.5" rx="1.4" width="3.8" x="18" y="5" />
    </>
  ),
  /**
   * Three concentric arcs plus the apex dot, the way iOS draws wifi. The arcs are
   * stroked with round caps instead of being filled wedges: at status-bar size a
   * hinting-friendly 1.9-unit stroke stays crisp where a 1-unit filled band turns
   * into a blob.
   */
  wifi: () => (
    <>
      <path
        d="M4.3 11.61A9.4 9.4 0 0 1 19.7 11.61"
        fill="none"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-width="1.9"
      />
      <path
        d="M6.68 13.27A6.5 6.5 0 0 1 17.32 13.27"
        fill="none"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-width="1.9"
      />
      <path
        d="M9.05 14.93A3.6 3.6 0 0 1 14.95 14.93"
        fill="none"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-width="1.9"
      />
      <circle cx="12" cy="17" r="1.15" />
    </>
  ),
  /** Battery body ring + charge level + the positive nub on the right. */
  battery: () => (
    <>
      <rect
        fill="none"
        height="11"
        rx="3.4"
        stroke="currentColor"
        stroke-width="1.8"
        width="18"
        x="1"
        y="6.5"
      />
      <rect height="7" rx="1.6" width="12" x="3.1" y="8.5" />
      <rect height="4.6" rx="1.3" width="2.6" x="19" y="9.7" />
    </>
  ),
};

/**
 * Narrows an icon name to the filled set.
 *
 * @param name Any renderable icon name.
 * @returns Whether the glyph is drawn with `fill` instead of `stroke`.
 */
function isStroke(name: IconName): name is StrokeIconName {
  return !(name in SOLID_PATHS);
}

/**
 * Renders the glyph for one icon name with the right drawing mode baked in.
 *
 * @param name Icon to draw.
 * @returns The glyph elements, without the wrapping `<svg>`.
 */
function renderGlyph(name: IconName): JSX.Element {
  if (isStroke(name)) return STROKE_PATHS[name]();
  return SOLID_PATHS[name]();
}

/**
 * The one icon component for the whole app.
 *
 * @param props.name Icon from the shared set.
 * @param props.size Square pixel size; defaults to 14.
 * @param props.title Accessible label. Without it the icon is `aria-hidden`.
 */
export function Icon(props: { name: IconName; size?: number; title?: string }) {
  const size = () => props.size ?? 14;
  const solid = () => !isStroke(props.name);
  return (
    <svg
      aria-hidden={props.title ? undefined : "true"}
      class="ui-icon"
      fill={solid() ? "currentColor" : "none"}
      height={size()}
      role={props.title ? "img" : undefined}
      stroke={solid() ? "none" : "currentColor"}
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="2"
      viewBox="0 0 24 24"
      width={size()}
    >
      <Show when={props.title}>
        <title>{props.title}</title>
      </Show>
      {renderGlyph(props.name)}
    </svg>
  );
}
