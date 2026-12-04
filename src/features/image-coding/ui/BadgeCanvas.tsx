import { createMemo, For } from "solid-js";
import { getCell, type BadgeImage } from "../domain/badge.ts";
import { sourceCellCss, tonerCellCss } from "../domain/palette.ts";
import { quantizeBadge, type MappingTable } from "../domain/quantize.ts";

export type BadgeCanvasProps = {
  badge: BadgeImage;

  mode: "source" | "toner";

  table?: MappingTable | null;
  cellSize?: number;
  ariaLabel?: string;
  class?: string;
};

export function BadgeCanvas(props: BadgeCanvasProps) {
  const painted = createMemo(() =>
    props.mode === "toner" && props.table ? quantizeBadge(props.badge, props.table) : props.badge,
  );

  const cells = createMemo(() => {
    const badge = painted();
    const out: { key: string; color: string }[] = [];
    for (let y = 0; y < badge.height; y += 1) {
      for (let x = 0; x < badge.width; x += 1) {
        const value = getCell(badge, x, y);
        out.push({
          key: `${x}-${y}`,
          color: props.mode === "toner" ? tonerCellCss(value) : sourceCellCss(value),
        });
      }
    }
    return out;
  });

  return (
    <div
      aria-label={props.ariaLabel}
      class={`badge-canvas${props.class ? ` ${props.class}` : ""}`}
      role={props.ariaLabel ? "img" : undefined}
      style={{
        "--grid-columns": String(painted().width),
        "--grid-cell-max": `${props.cellSize ?? 8}px`,
      }}
    >
      <For each={cells()}>
        {(item) => <span class="sample-cell" style={{ "background-color": item.color }} />}
      </For>
    </div>
  );
}
