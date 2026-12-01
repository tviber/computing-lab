/**
 * Stage 1 — the night watch.
 *
 * One knob decides everything: the square side `n`. The scan table shows, for
 * every side the student may pick, how many of the eight public cards the
 * receiver can still tell apart, so the failure is a shape they can see rather
 * than a verdict they have to guess. Picking a colliding pair draws both
 * originals side by side with the block that swallowed their difference boxed.
 */

import { createMemo, For, Show } from "solid-js";
import { badgeToMask, type BadgeEntry } from "../domain/badge.ts";
import { diffBounds } from "../domain/bits.ts";
import { downsampleMask } from "../domain/downsample.ts";
import { publicBadges } from "../domain/fixtures.ts";
import { signatureKey, maskSignatureAt } from "../domain/signature.ts";
import { confusionPairs, judgeGallery } from "../domain/recognize.ts";
import type { CodingStageDef } from "../domain/stages.ts";
import { BadgeCanvas } from "./BadgeCanvas.tsx";
import { SampleGrid } from "./SampleGrid.tsx";

export type NightWatchPanelProps = {
  stage: CodingStageDef;
  n: number | null;
  selectedPairKey: string | null;
  onSide: (n: number) => void;
  onSelectPair: (key: string | null) => void;
};

type PairView = { key: string; a: BadgeEntry; b: BadgeEntry };

export function NightWatchPanel(props: NightWatchPanelProps) {
  const gallery = publicBadges();
  const byId = new Map(gallery.map((entry) => [entry.id, entry]));
  const side = () => props.n ?? 8;

  const signatureOf = (entry: BadgeEntry) =>
    signatureKey(maskSignatureAt(badgeToMask(entry.badge), side()));

  const report = createMemo(() => judgeGallery(gallery, signatureOf));

  const scan = createMemo(() =>
    props.stage.probes.map((probe) => {
      const at = (entry: BadgeEntry) =>
        signatureKey(maskSignatureAt(badgeToMask(entry.badge), probe));
      const rows = judgeGallery(gallery, at);
      return {
        n: probe,
        identified: rows.identified,
        collisions: rows.total - rows.identified,
        cells: probe * probe,
      };
    }),
  );

  const pairs = createMemo<PairView[]>(() =>
    confusionPairs(gallery, signatureOf).flatMap((pair) => {
      const a = byId.get(pair.aId);
      const b = byId.get(pair.bId);
      return a && b ? [{ key: `${a.id}|${b.id}`, a, b }] : [];
    }),
  );

  const selected = createMemo<PairView | null>(() => {
    const listed = pairs();
    if (listed.length === 0) return null;
    return listed.find((pair) => pair.key === props.selectedPairKey) ?? listed[0];
  });

  const pairView = createMemo(() => {
    const pair = selected();
    if (!pair) return null;
    return {
      a: pair.a,
      b: pair.b,
      aSmall: downsampleMask(badgeToMask(pair.a.badge), side(), side()),
      bSmall: downsampleMask(badgeToMask(pair.b.badge), side(), side()),
      bounds: diffBounds(badgeToMask(pair.a.badge), badgeToMask(pair.b.badge)),
    };
  });

  const previewCard = createMemo(() => selected()?.a ?? gallery[0]);
  const previewSmall = createMemo(() =>
    downsampleMask(badgeToMask(previewCard().badge), side(), side()),
  );

  return (
    <section class="coding-panel night-watch">
      <h3>调分辨率</h3>
      <div class="coding-controls">
        <div class="coding-field">
          <span>正方形边长</span>
          <button
            aria-label="减小正方形边长 n"
            class="coding-step"
            disabled={side() <= 2}
            onClick={() => props.onSide(Math.max(2, side() - 1))}
            type="button"
          >
            −
          </button>
          <input
            aria-label="正方形边长 n"
            class="coding-number"
            max={16}
            min={2}
            onInput={(event) => {
              const value = Number(event.currentTarget.value);
              if (Number.isFinite(value)) props.onSide(value);
            }}
            step={1}
            type="number"
            value={side()}
          />
          <button
            aria-label="增大正方形边长 n"
            class="coding-step"
            disabled={side() >= 16}
            onClick={() => props.onSide(Math.min(16, side() + 1))}
            type="button"
          >
            +
          </button>
        </div>
        <div aria-label="候选边长" class="coding-chips" role="group">
          <For each={props.stage.probes}>
            {(probe) => (
              <button
                aria-pressed={probe === side() ? "true" : "false"}
                class="coding-chip"
                onClick={() => props.onSide(probe)}
                type="button"
              >
                {probe}
              </button>
            )}
          </For>
        </div>
      </div>

      <div class="coding-table-scroll" tabindex="0">
        <table class="coding-table">
          <caption>边长扫描：接收端还能认出几张</caption>
          <thead>
            <tr>
              <th scope="col">n</th>
              <th scope="col">格子数</th>
              <th scope="col">认得出</th>
              <th scope="col">撞脸对</th>
            </tr>
          </thead>
          <tbody>
            <For each={scan()}>
              {(row) => (
                <tr class={row.n === side() ? "is-current" : undefined}>
                  <th scope="row">
                    <button class="coding-link" onClick={() => props.onSide(row.n)} type="button">
                      {row.n}
                    </button>
                  </th>
                  <td>{row.cells}</td>
                  <td>
                    {row.identified} / {gallery.length}
                  </td>
                  <td>{row.collisions}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>

      <p class="coding-summary">
        {side()}×{side()}：认出 <strong>{report().identified}</strong> / {report().total} 张，撞脸{" "}
        <strong>{pairs().length}</strong> 对。
        <span class="coding-note">
          {" "}
          这张表只统计公开的 8 张；判题图谱另有 8 张未公开证件，只会更严。
        </span>
      </p>

      <div class="coding-columns">
        <figure class="sampling-result">
          <figcaption>
            接收端所见 {side()}×{side()}（{side() * side()} 格）
          </figcaption>
          <SampleGrid
            ariaLabel={`接收端看到的 ${side()}×${side()} 格子图`}
            cellSize={12}
            mask={previewSmall()}
          />
        </figure>

        <div class="coding-pairs">
          <h4>撞脸的证件</h4>
          <Show
            when={pairs().length > 0}
            fallback={<p class="coding-ok">这一档没有撞脸：八张都能分开。</p>}
          >
            <ol class="coding-pair-list">
              <For each={pairs()}>
                {(pair) => (
                  <li>
                    <button
                      aria-pressed={selected()?.key === pair.key ? "true" : "false"}
                      class="coding-pair-button"
                      onClick={() => props.onSelectPair(pair.key)}
                      type="button"
                    >
                      {pair.a.label} = {pair.b.label}
                    </button>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </div>
      </div>

      <Show when={pairView()}>
        {(view) => (
          <div class="coding-pair-detail">
            <p class="coding-note">
              两张原图只差 <strong>{view().bounds?.pixels ?? 0}</strong> 格；压到 {side()}×{side()}
              之后信号完全一样。
            </p>
            <div class="coding-pair-grids">
              <figure>
                <figcaption>{view().a.label} 原图</figcaption>
                <BadgeCanvas
                  ariaLabel={`${view().a.label} 原图`}
                  badge={view().a.badge}
                  cellSize={8}
                  mode="source"
                />
                <figcaption>接收端收到的格子</figcaption>
                <SampleGrid cellSize={10} mask={view().aSmall} />
              </figure>
              <figure>
                <figcaption>{view().b.label} 原图</figcaption>
                <BadgeCanvas
                  ariaLabel={`${view().b.label} 原图`}
                  badge={view().b.badge}
                  cellSize={8}
                  mode="source"
                />
                <figcaption>接收端收到的格子</figcaption>
                <SampleGrid cellSize={10} mask={view().bSmall} />
              </figure>
              <figure>
                <figcaption>
                  {view().a.label} 与 {view().b.label} 的差异位置
                </figcaption>
                <SampleGrid
                  cellSize={8}
                  mask={badgeToMask(view().a.badge)}
                  region={view().bounds}
                />
                <p class="coding-note">
                  差异在 ({view().bounds?.x0 ?? 0},{view().bounds?.y0 ?? 0}) 到（
                  {view().bounds?.x1 ?? 0},{view().bounds?.y1 ?? 0}）。
                </p>
              </figure>
            </div>
          </div>
        )}
      </Show>
    </section>
  );
}
