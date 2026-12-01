/**
 * Stage 5 — the bit budget.
 *
 * Width, height and colour depth multiply into one number that must stay under
 * 256, so every knob you raise takes bits away from the other two. The receiver
 * preview is drawn at the chosen resolution and depth, in real grey levels — the
 * point of the stage is that "more pixels" and "more greys" are not the same bet.
 */

import { createMemo, For, Show } from "solid-js";
import type { BadgeEntry } from "../domain/badge.ts";
import { publicBadges } from "../domain/fixtures.ts";
import { levelCount, budgetSignature } from "../domain/signature.ts";
import { MIN_SIDE, MAX_SIDE } from "../domain/downsample.ts";
import type { CodingStageDef } from "../domain/stages.ts";

export type BitBudgetPanelProps = {
  stage: CodingStageDef;
  width: number | null;
  height: number | null;
  bits: 1 | 2 | 3 | null;
  onTransfer: (next: { width?: number; height?: number; bits?: 1 | 2 | 3 }) => void;
};

function levelGrey(level: number, levels: number): string {
  const span = Math.max(1, levels - 1);
  const value = Math.round((level / span) * 255);
  return `rgb(${value} ${value} ${value})`;
}

/** One card as the receiver would see it: w×h cells of 2^bits greys. */
function LevelTile(props: {
  entry: BadgeEntry;
  width: number;
  height: number;
  bits: 1 | 2 | 3;
  cellSize: number;
}) {
  const levels = () => levelCount(props.bits);
  const cells = createMemo(() => {
    const signature = budgetSignature(props.entry.badge, props.width, props.height, props.bits);
    const out: string[] = [];
    for (let index = 0; index < props.width * props.height; index += 1) {
      out.push(levelGrey(parseInt(signature.levels[index] ?? "0", 36), levels()));
    }
    return out;
  });
  return (
    <figure class="coding-tile">
      <figcaption>{props.entry.label}</figcaption>
      <div
        aria-label={`${props.entry.label} 的 ${props.width}×${props.height} 接收图`}
        class="badge-canvas"
        role="img"
        style={{
          "--grid-columns": String(props.width),
          "--grid-cell-max": `${props.cellSize}px`,
        }}
      >
        <For each={cells()}>
          {(color) => <span class="sample-cell" style={{ "background-color": color }} />}
        </For>
      </div>
    </figure>
  );
}

export function BitBudgetPanel(props: BitBudgetPanelProps) {
  const width = () => props.width ?? 8;
  const height = () => props.height ?? 8;
  const bits = () => props.bits ?? 3;
  const used = () => width() * height() * bits();
  const limit = () => props.stage.bitBudget ?? 256;
  const within = () => used() <= limit();
  const levels = () => levelCount(bits());
  const previews = createMemo(() => publicBadges().slice(0, 4));

  return (
    <section class="coding-panel bit-budget">
      <h3>三个旋钮，一份预算</h3>

      <div class="coding-sliders">
        <label class="coding-field">
          <span>
            宽度 <strong>{width()}</strong>
          </span>
          <input
            aria-label="传输宽度"
            class="coding-range"
            max={MAX_SIDE}
            min={MIN_SIDE}
            onInput={(event) => props.onTransfer({ width: Number(event.currentTarget.value) })}
            step={1}
            type="range"
            value={width()}
          />
        </label>
        <label class="coding-field">
          <span>
            高度 <strong>{height()}</strong>
          </span>
          <input
            aria-label="传输高度"
            class="coding-range"
            max={MAX_SIDE}
            min={MIN_SIDE}
            onInput={(event) => props.onTransfer({ height: Number(event.currentTarget.value) })}
            step={1}
            type="range"
            value={height()}
          />
        </label>
        <label class="coding-field">
          <span>
            色深 <strong>{bits()}</strong> bit（{levels()} 档）
          </span>
          <input
            aria-label="色深 bits"
            class="coding-range"
            max={3}
            min={1}
            onInput={(event) =>
              props.onTransfer({ bits: Number(event.currentTarget.value) as 1 | 2 | 3 })
            }
            step={1}
            type="range"
            value={bits()}
          />
        </label>
      </div>

      {/* Presets sit with the knobs, not under the tiles: four tiles and three
          presets side by side read as if every tile had its own preset. */}
      <div class="coding-field coding-presets">
        <span>预设</span>
        <div aria-label="传输预设" class="coding-chips" role="group">
          <For
            each={[
              { label: "16×16×1", width: 16, height: 16, bits: 1 as const },
              { label: "8×8×3", width: 8, height: 8, bits: 3 as const },
              { label: "12×12×1", width: 12, height: 12, bits: 1 as const },
            ]}
          >
            {(preset) => (
              <button
                class="coding-chip"
                onClick={() =>
                  props.onTransfer({
                    width: preset.width,
                    height: preset.height,
                    bits: preset.bits,
                  })
                }
                type="button"
              >
                {preset.label}
              </button>
            )}
          </For>
        </div>
      </div>

      <div class="coding-budget">
        <p class="coding-budget-formula">
          {width()} × {height()} × {bits()} = <strong>{used()}</strong> / {limit()} 比特
        </p>
        <div
          aria-label="比特预算条"
          aria-valuemax={limit()}
          aria-valuemin={0}
          aria-valuenow={Math.min(used(), limit())}
          class="coding-budget-bar"
          role="progressbar"
        >
          <span
            class={`coding-budget-fill${within() ? "" : " is-over"}`}
            style={{ width: `${Math.min(100, (used() / limit()) * 100)}%` }}
          />
        </div>
        <Show when={!within()}>
          <p class="coding-note is-bad">超预算了：{used()} 比特。降一点宽度、高度或色深。</p>
        </Show>
        <Show when={within()}>
          <p class="coding-note">
            还剩 {limit() - used()} 比特。每个格子记一份 {levels()} 档的平均亮度。
          </p>
        </Show>
      </div>

      <div class="coding-tiles">
        <For each={previews()}>
          {(entry) => (
            <LevelTile
              bits={bits()}
              cellSize={Math.max(4, Math.round(160 / Math.max(width(), height())))}
              entry={entry}
              height={height()}
              width={width()}
            />
          )}
        </For>
      </div>
    </section>
  );
}
