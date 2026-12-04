import { createMemo, createSignal, For, Show } from "solid-js";
import type { BitMask, DiffBounds } from "../domain/bits.ts";

export type SampleGridProps = {
  mask: BitMask;

  cellSize?: number;

  ariaLabel?: string;

  region?: DiffBounds | null;

  marked?: Uint8Array | null;

  onCell?: (x: number, y: number) => void;

  cellLabel?: (x: number, y: number, ink: boolean) => string;
  class?: string;
};

export function SampleGrid(props: SampleGridProps) {
  const [painting, setPainting] = createSignal<0 | 1 | null>(null);
  let lastPaintedIndex: number | null = null;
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
    "--grid-cell-max": `${cell()}px`,
  });

  const inkAt = (x: number, y: number) => props.mask.cells[y * props.mask.width + x] === 1;

  const paintCell = (x: number, y: number, value: 0 | 1) => {
    if (inkAt(x, y) === (value === 1)) return;
    props.onCell?.(x, y);
  };

  const cellIndexAtPoint = (board: HTMLElement, clientX: number, clientY: number) => {
    const rect = board.getBoundingClientRect();
    const left = rect.left + board.clientLeft;
    const top = rect.top + board.clientTop;
    const width = board.clientWidth;
    const height = board.clientHeight;
    if (width <= 0 || height <= 0) return null;
    if (clientX < left || clientX >= left + width || clientY < top || clientY >= top + height) {
      return null;
    }
    const x = Math.min(
      props.mask.width - 1,
      Math.floor(((clientX - left) / width) * props.mask.width),
    );
    const y = Math.min(
      props.mask.height - 1,
      Math.floor(((clientY - top) / height) * props.mask.height),
    );
    return y * props.mask.width + x;
  };

  const releasePainting = () => {
    setPainting(null);
    lastPaintedIndex = null;
  };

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
          onPointerCancel={releasePainting}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") releasePainting();
          }}
          onPointerMove={(event) => {
            const value = painting();
            if (value === null || event.pointerType === "mouse") return;
            const index = cellIndexAtPoint(event.currentTarget, event.clientX, event.clientY);
            if (index === null || index === lastPaintedIndex) return;
            lastPaintedIndex = index;
            const x = index % props.mask.width;
            const y = Math.floor(index / props.mask.width);
            paintCell(x, y, value);
          }}
          onPointerUp={releasePainting}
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
                onClick={(event) => {

                  if (event.detail !== 0) return;
                  props.onCell?.(item.x, item.y);
                }}
                onPointerDown={(event) => {
                  if (event.pointerType === "mouse" && event.button !== 0) return;
                  const value = inkAt(item.x, item.y) ? 0 : 1;
                  setPainting(value);
                  lastPaintedIndex = item.y * props.mask.width + item.x;
                  props.onCell?.(item.x, item.y);
                }}
                onPointerEnter={() => {
                  const value = painting();
                  if (value === null) return;

                  paintCell(item.x, item.y, value);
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
