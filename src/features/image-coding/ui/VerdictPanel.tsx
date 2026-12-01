/**
 * The shared verdict panel.
 *
 * One shape for all five stages: pass/fail, how many cards the receiver could
 * still tell apart, the budget readout, the collisions that remain, and then the
 * evidence *for this stage's mode* — the forged code diff, the merged colour
 * pairs, or the transfer grid. Nothing here decides anything; the judge already
 * did, and the panel only renders its report.
 */

import { createMemo, For, Show } from "solid-js";
import { bitmaskFromBase64, type BitMask } from "../domain/bits.ts";
import type { PackedBits } from "../domain/protocol.ts";
import { sourceColor, tonerColor, TO_PAPER } from "../domain/palette.ts";
import type { CodingMode } from "../domain/stages.ts";
import type { ImageCodingJudgeResult } from "../domain/protocol.ts";
import { SampleGrid } from "./SampleGrid.tsx";

export type VerdictPanelProps = {
  outcome: ImageCodingJudgeResult;
  mode: CodingMode;
};

function maskOf(packed: PackedBits | null | undefined): BitMask | null {
  if (!packed) return null;
  return bitmaskFromBase64(packed.width, packed.height, packed.b64);
}

function diffMarks(a: BitMask | null, b: BitMask | null): Uint8Array | null {
  if (!a || !b || a.cells.length !== b.cells.length) return null;
  const marks = new Uint8Array(a.cells.length);
  for (let index = 0; index < marks.length; index += 1) {
    marks[index] = a.cells[index] === b.cells[index] ? 0 : 1;
  }
  return marks;
}

export function VerdictPanel(props: VerdictPanelProps) {
  const outcome = () => props.outcome;
  const budget = () => outcome().budget;

  const evidence = createMemo(() => {
    const card = outcome().evidence;
    if (!card) return null;
    return {
      aFull: maskOf(card.a.full),
      aSmall: maskOf(card.a.small),
      aColor: maskOf(card.a.color),
      bFull: maskOf(card.b.full),
      bSmall: maskOf(card.b.small),
      bColor: maskOf(card.b.color),
      aLabel: card.a.label,
      bLabel: card.b.label,
      diff: card.diff,
    };
  });

  const forge = createMemo(() => outcome().forge);
  const forgeCodes = createMemo(() => {
    const report = forge();
    if (!report) return null;
    return {
      official: maskOf(report.officialSignature),
      submitted: maskOf(report.submittedSignature),
      edited: maskOf(report.editedPixels),
    };
  });

  const palette = createMemo(() => outcome().palette);

  return (
    <section
      aria-label="判定结果"
      class={`coding-panel verdict-panel${outcome().passed ? " is-pass" : ""}`}
    >
      <header class="coding-verdict-head">
        <h3>{outcome().passed ? "通过" : "未通过"}</h3>
        <p class="coding-summary">
          接收端认出 <strong>{outcome().identified}</strong> / {outcome().total} 张（
          {Math.round(outcome().accuracy * 100)}%）
        </p>
        <p class={`coding-note${budget().withinBudget ? "" : " is-bad"}`}>
          {budget().label}：{budget().used} / {budget().limit}
        </p>
      </header>

      <Show when={outcome().collisions.length > 0}>
        <div class="coding-collisions">
          <h4>仍然冲突的卡片图</h4>
          <ul class="coding-pair-list">
            <For each={outcome().collisions}>
              {(pair) => (
                <li>
                  {pair.aLabel} = {pair.bLabel}
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>

      <Show when={evidence()}>
        {(card) => (
          <div class="coding-evidence">
            <h4>碰撞证据</h4>
            <div class="coding-pair-grids">
              <figure>
                <figcaption>{card().aLabel}</figcaption>
                <Show when={card().aFull}>
                  {(mask) => <SampleGrid cellSize={7} mask={mask()} region={card().diff} />}
                </Show>
                <Show when={card().aSmall}>
                  {(mask) => <SampleGrid cellSize={9} mask={mask()} />}
                </Show>
                <Show when={card().aColor}>
                  {(mask) => <SampleGrid cellSize={9} mask={mask()} />}
                </Show>
              </figure>
              <figure>
                <figcaption>{card().bLabel}</figcaption>
                <Show when={card().bFull}>
                  {(mask) => <SampleGrid cellSize={7} mask={mask()} region={card().diff} />}
                </Show>
                <Show when={card().bSmall}>
                  {(mask) => <SampleGrid cellSize={9} mask={mask()} />}
                </Show>
                <Show when={card().bColor}>
                  {(mask) => <SampleGrid cellSize={9} mask={mask()} />}
                </Show>
              </figure>
            </div>
            <Show when={card().diff}>
              {(diff) => (
                <p class="coding-note">
                  两张原图只在 ({diff().x0},{diff().y0})–({diff().x1},{diff().y1}) 这{" "}
                  {diff().pixels} 格上有差别。
                </p>
              )}
            </Show>
          </div>
        )}
      </Show>

      <Show when={props.mode === "forge" && forgeCodes()}>
        {(codes) => (
          <div class="coding-evidence">
            <h4>通行码对照</h4>
            <div class="coding-compare">
              <figure>
                <figcaption>官方</figcaption>
                <Show when={codes().official}>
                  {(mask) => <SampleGrid cellSize={14} mask={mask()} />}
                </Show>
              </figure>
              <figure>
                <figcaption>你的</figcaption>
                <Show when={codes().submitted}>
                  {(mask) => (
                    <SampleGrid
                      cellSize={14}
                      mask={mask()}
                      marked={diffMarks(codes().official, codes().submitted)}
                    />
                  )}
                </Show>
              </figure>
              <figure>
                <figcaption>改动的格子</figcaption>
                <Show when={codes().edited}>
                  {(mask) => <SampleGrid cellSize={9} mask={mask()} />}
                </Show>
              </figure>
            </div>
            <p class="coding-note">
              通行码不符 {forge()?.signatureDiffs.length ?? 0} 格，与原图差异{" "}
              {forge()?.editDistance ?? 0} / {forge()?.editRequired ?? 0} 格。
            </p>
          </div>
        )}
      </Show>

      <Show when={palette()}>
        {(report) => (
          <div class="coding-evidence">
            <h4>映射表</h4>
            <table class="coding-table">
              <thead>
                <tr>
                  <th scope="col">源色</th>
                  <th scope="col">印成</th>
                  <Show when={report().defaultTable}>
                    <th scope="col">默认</th>
                  </Show>
                </tr>
              </thead>
              <tbody>
                <For each={report().table}>
                  {(target, index) => (
                    <tr>
                      <th scope="row">{sourceColor(index() + 1).name}</th>
                      <td>{target === TO_PAPER ? "纸白" : tonerColor(target).name}</td>
                      <Show when={report().defaultTable}>
                        <td>
                          {(report().defaultTable ?? [])[index()] === target
                            ? "（同）"
                            : (report().defaultTable ?? [])[index()] === TO_PAPER
                              ? "纸白"
                              : tonerColor((report().defaultTable ?? [])[index()] ?? 0).name}
                        </td>
                      </Show>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
            <Show when={report().overrides !== null}>
              <p class="coding-note">改动 {report().overrides} 条。</p>
            </Show>
            <Show when={report().merged.length > 0}>
              <ul class="coding-merge-list">
                <For each={report().merged}>
                  {(pair) => (
                    <li>
                      {sourceColor(pair.aIndex).name} 与 {sourceColor(pair.bIndex).name}{" "}
                      共用同一个落点
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </div>
        )}
      </Show>

      <Show when={outcome().budgetReport}>
        {(report) => (
          <div class="coding-evidence">
            <h4>传输单</h4>
            <p class="coding-note">
              {report().width} × {report().height} × {report().bits} bit = {report().used} 比特，
              {report().levels} 档灰度，{report().cells} 个格子。
            </p>
            <div class="coding-tiles">
              <For each={Object.entries(report().grids).slice(0, 4)}>
                {([id, packed]) => (
                  <figure class="coding-tile">
                    <figcaption>{id}</figcaption>
                    <Show when={maskOf(packed)}>
                      {(mask) => <SampleGrid cellSize={6} mask={mask()} />}
                    </Show>
                  </figure>
                )}
              </For>
            </div>
          </div>
        )}
      </Show>
    </section>
  );
}
