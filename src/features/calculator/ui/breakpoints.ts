/**
 * Viewport breakpoints for the calculator bench, in one place.
 *
 * `NARROW_QUERY` is where the rail stacks above the workspace and the canvas
 * switches to touch-sized ports; it mirrors `@media (max-width: 1023px)` in
 * `calculator.css`. `COMPACT_QUERY` is the phone layout that folds the tool
 * dock into tabs and mirrors `@media (max-width: 767px)`.
 */
export const NARROW_QUERY = "(max-width: 1023px)";
export const COMPACT_QUERY = "(max-width: 767px)";

/** Whether `query` currently matches; false when `matchMedia` is unavailable. */
export function matchesQuery(query: string): boolean {
  return window.matchMedia?.(query).matches ?? false;
}
