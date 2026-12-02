/**
 * Stage 3 — colour territory.
 *
 * The plane is lightness × saturation; hue is only how a colour is *drawn*, never
 * how it is compared. The big map is painted once per loadout through ImageData,
 * so a hundred-by-hundred Voronoi diagram costs one pass instead of ten thousand
 * DOM nodes. Two source inks that land in the same patch light the red lamp: that
 * difference is already gone before the printer is asked to reproduce it.
 */

import { createEffect, createMemo, For, Show } from "solid-js";
import { Hint } from "../../../shared/ui/Hint";
import { hslToRgb, type PlaneColor } from "../domain/plane.ts";
import {
  PAPER,
  SOURCE_COLORS,
  TONER_RACK,
  TO_PAPER,
  sourceColor,
  sourcePoint,
  tonerColor,
} from "../domain/palette.ts";
import { publicBadges } from "../domain/fixtures.ts";
import { judgeGallery } from "../domain/recognize.ts";
import { signatureKey, tonerSignature } from "../domain/signature.ts";
import { mergedColorPairs, territoryGrid } from "../domain/territories.ts";
import type { CodingStageDef } from "../domain/stages.ts";
import { nnTable, type MappingTable } from "../domain/quantize.ts";

const PLANE_SIZE = 100;

export type ColorTerritoryPanelProps = {
  stage: CodingStageDef;
  toners: number[];
  onToggleToner: (index: number) => void;
  /** Stage 4 supplies a hand-written table; stage 3 uses the nearest-toner rule. */
  table?: MappingTable | null;
};

/** Hue of the ink that owns a plane patch — paper keeps a neutral grey. */
function patchColor(territory: number, lightness: number, saturation: number): PlaneColor {
  if (territory === TO_PAPER) {
    return { ...PAPER, lightness, saturation: Math.round(saturation * 0.15) };
  }
  return { ...tonerColor(territory), lightness, saturation };
}

export function ColorTerritoryPanel(props: ColorTerritoryPanelProps) {
  const slots = () => props.stage.tonerSlots ?? TONER_RACK.length;
  const chart = createMemo(() => territoryGrid(props.toners, PLANE_SIZE));
  const table = createMemo<MappingTable>(() => props.table ?? nnTable(props.toners));
  const merged = createMemo(() => mergedColorPairs(table()));
  const full = () => props.toners.length >= slots();
  const gallery = publicBadges();
  const report = createMemo(() =>
    judgeGallery(gallery, (entry) => signatureKey(tonerSignature(entry.badge, table()))),
  );
  /** Merged inks only cost colour contrast; shape can still separate the cards. */
  const shapesHold = () => report().identified === report().total;

  let canvas: HTMLCanvasElement | undefined;

  /** Paint the whole plane in one ImageData pass — 10 000 cells, one put. */
  const paint = (grid: Int8Array) => {
    const element = canvas;
    if (!element) return;
    const context = element.getContext("2d");
    if (!context) return;
    const image = context.createImageData(PLANE_SIZE, PLANE_SIZE);
    const step = PLANE_SIZE > 1 ? 100 / (PLANE_SIZE - 1) : 0;
    for (let y = 0; y < PLANE_SIZE; y += 1) {
      for (let x = 0; x < PLANE_SIZE; x += 1) {
        const color = patchColor(
          grid[y * PLANE_SIZE + x] ?? TO_PAPER,
          Math.round(x * step),
          Math.round(y * step),
        );
        const [red, green, blue] = hslToRgb(color);
        const offset = (y * PLANE_SIZE + x) * 4;
        image.data[offset] = red;
        image.data[offset + 1] = green;
        image.data[offset + 2] = blue;
        image.data[offset + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  };

  createEffect(chart, (grid) => paint(grid));

  const pointStyle = (lightness: number, saturation: number) => ({
    left: `${lightness}%`,
    top: `${saturation}%`,
  });

  return (
    <section class="coding-panel color-territory">
      <h3>四支墨粉，八种源色</h3>
      <p class="coding-note">
        已装 <strong>{props.toners.length}</strong> / {slots()}{" "}
        支。每种源色分配给明度和饱和度平面上最近的墨粉，纸白始终可用。
      </p>

      <div aria-label="墨粉槽" class="coding-chips" role="group">
        <For each={TONER_RACK}>
          {(toner, index) => (
            <button
              aria-pressed={props.toners.includes(index()) ? "true" : "false"}
              class="coding-chip is-toner"
              disabled={!props.toners.includes(index()) && full()}
              onClick={() => props.onToggleToner(index())}
              style={{
                "--chip-color": `hsl(${toner.hue} ${toner.saturation}% ${toner.lightness}%)`,
              }}
              type="button"
            >
              <span class="coding-swatch" />
              {toner.name}
            </button>
          )}
        </For>
      </div>

      <div class="coding-plane-wrap">
        <canvas
          aria-label="颜色分区图"
          class="coding-plane"
          height={PLANE_SIZE}
          ref={(element) => {
            canvas = element;
            paint(chart());
          }}
          role="img"
          width={PLANE_SIZE}
        />
        <For each={SOURCE_COLORS}>
          {(color, index) => (
            <Hint
              as="span"
              class="coding-marker"
              content={color.name}
              style={{
                ...pointStyle(
                  sourcePoint(index() + 1).lightness,
                  sourcePoint(index() + 1).saturation,
                ),
                "--chip-color": `hsl(${color.hue} ${color.saturation}% ${color.lightness}%)`,
              }}
              tabindex={-1}
            />
          )}
        </For>
      </div>
      <p class="coding-axis">
        横轴 明度 →（0 黑，100 白）；纵轴 饱和度 →（0 灰，100 艳）。色相不参与距离。
      </p>

      <div class="coding-territories">
        <h4>源色到墨粉</h4>
        <ul class="coding-territory-list">
          <For each={SOURCE_COLORS}>
            {(color, index) => {
              const target = () => table()[index()] ?? TO_PAPER;
              const flag = () => (target() === TO_PAPER ? "纸白" : tonerColor(target()).name);
              return (
                <li>
                  <span
                    class="coding-swatch"
                    style={{
                      "--chip-color": `hsl(${color.hue} ${color.saturation}% ${color.lightness}%)`,
                    }}
                  />
                  {color.name} → {flag()}
                </li>
              );
            }}
          </For>
        </ul>
      </div>

      <div
        class={
          merged().length === 0
            ? "coding-merged"
            : shapesHold()
              ? "coding-merged has-merge"
              : "coding-merged has-merge is-collision"
        }
      >
        <h4>
          <span class="coding-lamp" />
          被合并的颜色对：{merged().length}
        </h4>
        <Show
          when={merged().length > 0}
          fallback={<p class="coding-ok">没有两种源色落进同一支墨粉，印出来的差异都还在。</p>}
        >
          <ul class="coding-merge-list">
            <For each={merged()}>
              {(pair) => (
                <li>
                  {sourceColor(pair.aIndex).name} 与 {sourceColor(pair.bIndex).name} 都印成
                  {pair.toner === TO_PAPER ? "纸白" : tonerColor(pair.toner).name}
                </li>
              )}
            </For>
          </ul>
          <p class={`coding-note${shapesHold() ? "" : " is-bad"}`}>
            {shapesHold()
              ? "形状仍可区分。颜色合并只抹掉颜色差异，卡片图还能靠形状区分。"
              : "接收端已经分不清。有卡片图印出来完全一样。"}
          </p>
        </Show>
      </div>
    </section>
  );
}
