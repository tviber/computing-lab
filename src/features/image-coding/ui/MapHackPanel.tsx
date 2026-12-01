/**
 * Stage 4 — the map hacker.
 *
 * The cartridges are welded: black, indigo, cyan, green. The only freedom left is
 * the mapping table itself, and four edits of it. Picking a source ink selects it;
 * picking a cartridge reassigns it. The quota bar refuses the fifth change in the
 * reducer, so the panel only has to show how many are left.
 */

import { createMemo, For, Show } from "solid-js";
import { SOURCE_COLORS, TO_PAPER, tonerColor } from "../domain/palette.ts";
import { publicBadges } from "../domain/fixtures.ts";
import { countOverrides, nnTable, type MappingTable } from "../domain/quantize.ts";
import { judgeGallery } from "../domain/recognize.ts";
import { signatureKey, tonerSignature } from "../domain/signature.ts";
import { mergedColorPairs } from "../domain/territories.ts";
import type { CodingStageDef } from "../domain/stages.ts";

export type MapHackPanelProps = {
  stage: CodingStageDef;
  /** Hand-written table, or null while the printer default is in force. */
  table: number[] | null;
  onAssign: (sourceIndex: number, target: number) => void;
};

export function MapHackPanel(props: MapHackPanelProps) {
  const loadout = () => props.stage.fixedLoadout ?? [];
  const defaults = createMemo<number[]>(() => nnTable(loadout()));
  const effective = createMemo<MappingTable>(() => props.table ?? defaults());
  const overrides = createMemo(() => countOverrides(effective(), defaults()));
  const budget = () => props.stage.overrideBudget ?? 4;
  const remaining = () => Math.max(0, budget() - overrides());
  const targets = createMemo(() => [...loadout(), TO_PAPER].sort((left, right) => left - right));
  const merged = createMemo(() => mergedColorPairs(effective()));
  const gallery = publicBadges();
  const report = createMemo(() =>
    judgeGallery(gallery, (entry) => signatureKey(tonerSignature(entry.badge, effective()))),
  );
  /** Merged inks only cost colour contrast; shape can still separate the cards. */
  const shapesHold = () => report().identified === report().total;

  const label = (target: number) => (target === TO_PAPER ? "纸白" : tonerColor(target).name);

  return (
    <section class="coding-panel map-hacker">
      <h3>固定的墨粉</h3>
      <div class="coding-chips" aria-label="固定的墨粉" role="group">
        <For each={loadout()}>
          {(index) => (
            <span class="coding-chip is-locked">
              <span
                class="coding-swatch"
                style={{
                  "--chip-color": `hsl(${tonerColor(index).hue} ${tonerColor(index).saturation}% ${tonerColor(index).lightness}%)`,
                }}
              />
              {tonerColor(index).name}
            </span>
          )}
        </For>
      </div>

      <div class="coding-quota">
        已改 <strong>{overrides()}</strong> / {budget()} 条，还能改 <strong>{remaining()}</strong>{" "}
        条。
      </div>

      <table class="coding-table">
        <caption>源色 → 墨粉</caption>
        <thead>
          <tr>
            <th scope="col">源色</th>
            <th scope="col">现在印成</th>
            <th scope="col">改派</th>
          </tr>
        </thead>
        <tbody>
          <For each={SOURCE_COLORS}>
            {(color, index) => {
              // The reducer's table is 0-based: slot `index()` is this row's ink.
              // `current` reads the same slot, so the label and the write agree.
              const sourceIndex = () => index();
              const current = () => effective()[index()] ?? TO_PAPER;
              const isOverridden = () => current() !== defaults()[index()];
              return (
                <tr class={isOverridden() ? "is-overridden" : undefined}>
                  <th scope="row">
                    <span
                      class="coding-swatch"
                      style={{
                        "--chip-color": `hsl(${color.hue} ${color.saturation}% ${color.lightness}%)`,
                      }}
                    />
                    {color.name}
                  </th>
                  <td>
                    {isOverridden() ? "✎ " : ""}
                    {label(current())}
                  </td>
                  <td>
                    <div class="coding-chips" role="group" aria-label={`${color.name} 的可选墨粉`}>
                      <For each={targets()}>
                        {(target) => (
                          <button
                            aria-pressed={target === current() ? "true" : "false"}
                            class="coding-chip is-small"
                            disabled={
                              target === current() ||
                              (remaining() === 0 && target !== defaults()[index()])
                            }
                            onClick={() => props.onAssign(sourceIndex(), target)}
                            type="button"
                          >
                            {label(target)}
                          </button>
                        )}
                      </For>
                    </div>
                  </td>
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>

      <Show when={!props.table}>
        <p class="coding-note">当前是打印机默认的“最近色”表，还没改动。</p>
      </Show>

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
          仍被合并的颜色对：{merged().length}
        </h4>
        <Show
          when={merged().length > 0}
          fallback={<p class="coding-ok">全部八种源色都各有归宿，印出来的差异都还在。</p>}
        >
          <ul class="coding-merge-list">
            <For each={merged()}>
              {(pair) => (
                <li>
                  {SOURCE_COLORS[pair.aIndex - 1].name} 与 {SOURCE_COLORS[pair.bIndex - 1].name}{" "}
                  都印成
                  {label(pair.toner)}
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
