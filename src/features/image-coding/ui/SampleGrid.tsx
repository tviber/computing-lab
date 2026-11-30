/**
 * A binary grid: the shared renderer for every 0/1 mask in this lab.
 *
 * Two personalities, one component:
 * - **read-only** (`ariaLabel` given): renders as a single `<button>` so the
 *   receiver preview is a real control the e2e suite can focus and activate.
 * - **paintable** (`onCell` given): renders a `role="grid"` of gridcells so the
 *   stage-2 board is reachable from the keyboard.
 *
 * Overlays (the collision diff box) are absolutely positioned percentages, so the
 * grid can scale without recomputing pixel offsets.
 */

import { createMemo, createSignal, For, Show } from "solid-js";
import type { BitMask, DiffBounds } from "../domain/bits.ts";

export type SampleGridProps = {
  mask: BitMask;
  /** Cell edge in CSS pixels. */
  cellSize?: number;
  /** Accessible name; when set (and not paintable) the grid is one button. */
  ariaLabel?: string;
  /** Difference box drawn over the grid, in cell coordinates. */
  region?: DiffBounds | null;
  /** Per-cell marks: 1 = highlight this cell (e.g. a changed pixel). */
  marked?: Uint8Array | null;
  /** Paint handler — passing it turns the grid into a paintable board. */
  onCell?: (x: number, y: number) => void;
  /** Accessible name for one cell, used only on paintable boards. */
  cellLabel?: (x: number, y: number, ink: boolean) => string;
  class?: string;
};

export function SampleGrid(props: SampleGridProps) {
  const [painting, setPainting] = createSignal<0 | 1 | null>(null);
  const paintable = () => typeof props.onCell === "function";
  const cell = () => props.cellSize ?? 10;
  const columns = createMemo(() => props.mask.width);

  const cells = createMemo(() => {
    const out: { x: number; y: number; ink: boolean; marked: boolean }[] = [];
    for (let y = 0; y < props.mask.height; y += 1) {
      for (let x = 0; x < props.mask.width; x += 1) {
        const index = y * props.mask.width + x;
        out.push({
          x,
          y,
          ink: props.mask.cells[index] === 1,
          marked: props.marked ? props.marked[index] === 1 : false,
        });
      }
    }
    return out;
  });

  const frameStyle = () => ({
    "--grid-columns": String(columns()),
    "--grid-cell": `${cell()}px`,
  });

  const regionStyle = (region: DiffBounds): Record<string, string> => {
    const width = props.mask.width;
    const height = props.mask.height;
    return {
      left: `${(region.x0 / width) * 100}%`,
      top: `${(region.y0 / height) * 100}%`,
      width: `${((region.x1 - region.x0 + 1) / width) * 100}%`,
      height: `${((region.y1 - region.y0 + 1) / height) * 100}%`,
    };
  };

  return (
    <div class={`sample-grid-frame${props.class ? ` ${props.class}` : ""}`} style={frameStyle()}>
      <Show
        when={paintable()}
        fallback={
          <button aria-label={props.ariaLabel} class="sample-grid is-readonly" type="button">
            <For each={cells()}>
              {(item) => (
                <span
                  class={`sample-cell${item.ink ? " is-ink" : ""}${item.marked ? " is-marked" : ""}`}
                />
              )}
            </For>
          </button>
        }
      >
        <div
          aria-label={props.ariaLabel}
          class="sample-grid is-paintable"
          role="grid"
          onPointerLeave={() => setPainting(null)}
          onPointerUp={() => setPainting(null)}
        >
          <For each={cells()}>
            {(item) => (
              <button
                aria-label={
                  props.cellLabel
                    ? props.cellLabel(item.x, item.y, item.ink)
                    : `格子 ${item.x},${item.y}`
                }
                aria-pressed={item.ink ? "true" : "false"}
                class={`sample-cell${item.ink ? " is-ink" : ""}${item.marked ? " is-marked" : ""}`}
                onClick={() => props.onCell?.(item.x, item.y)}
                onPointerDown={() => setPainting(item.ink ? 1 : 0)}
                onPointerEnter={() => {
                  const value = painting();
                  if (value === null) return;
                  // Only paint cells that still need the value: dragging should be
                  // idempotent, not thrash the autosave queue.
                  if ((value === 1) !== item.ink) props.onCell?.(item.x, item.y);
                }}
                role="gridcell"
                type="button"
              />
            )}
          </For>
        </div>
      </Show>
      <Show when={props.region}>
        {(region) => <span class="sample-grid-region" style={regionStyle(region())} />}
      </Show>
    </div>
  );
}
