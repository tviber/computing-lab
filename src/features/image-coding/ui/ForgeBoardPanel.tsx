/**
 * Stage 2 — the forged pass.
 *
 * The 16×16 board starts as the official artwork. Every keystroke is measured
 * twice: the 8×8 pass code it reduces to (which must stay equal) and the number
 * of pixels it moved away from the original (which must reach eight). Painting a
 * cell whose block is not already 3-to-1 flips the code, so the two meters move
 * independently and the student can see why.
 */

import { createMemo, Show } from "solid-js";
import { badgeToMask } from "../domain/badge.ts";
import { hamming, inkCount, type BitMask } from "../domain/bits.ts";
import { downsampleMask } from "../domain/downsample.ts";
import { officialBadge, officialSignature } from "../domain/fixtures.ts";
import type { CodingStageDef } from "../domain/stages.ts";
import { BadgeCanvas } from "./BadgeCanvas.tsx";
import { SampleGrid } from "./SampleGrid.tsx";

/**
 * How many more cells stage 2 needs before the board may be submitted.
 *
 * The submit button lives on the page, so the rule is exported from here and
 * shared: the panel shows it as a meter, the page uses it to disable the button.
 */
export function forgeShortfall(stage: CodingStageDef, board: BitMask): number {
  const required = stage.editRequired ?? 8;
  return Math.max(0, required - hamming(board, badgeToMask(officialBadge())));
}

export type ForgeBoardPanelProps = {
  stage: CodingStageDef;
  board: BitMask;
  onToggleCell: (x: number, y: number) => void;
  onResetBoard: () => void;
};

export function ForgeBoardPanel(props: ForgeBoardPanelProps) {
  /** The official 16×16 ink mask — what "没改过" means, pixel for pixel. */
  const officialInk = createMemo(() => badgeToMask(officialBadge()));
  /** The official 8×8 pass code. */
  const officialCode = createMemo(() => officialSignature());

  const editDistance = createMemo(() => hamming(props.board, officialInk()));
  const required = () => props.stage.editRequired ?? 8;

  const edited = createMemo(() => {
    const official = officialInk();
    const marks = new Uint8Array(props.board.cells.length);
    let count = 0;
    for (let i = 0; i < marks.length; i += 1) {
      if (props.board.cells[i] !== official.cells[i]) {
        marks[i] = 1;
        count += 1;
      }
    }
    return { marks, count };
  });

  const submitted = createMemo(() => downsampleMask(props.board, 8, 8));

  const codeDiffs = createMemo(() => {
    const official = officialCode();
    const mine = submitted();
    const cells: number[] = [];
    for (let i = 0; i < mine.cells.length; i += 1) {
      if (mine.cells[i] !== official.cells[i]) cells.push(i);
    }
    return cells;
  });

  const codeMarks = createMemo(() => {
    const marks = new Uint8Array(submitted().cells.length);
    for (const index of codeDiffs()) marks[index] = 1;
    return marks;
  });

  return (
    <section class="coding-panel forge-board">
      <h3>构造一张 16×16 卡片图</h3>
      <div class="coding-columns">
        <div class="coding-board">
          <SampleGrid
            ariaLabel="16×16 卡片图画板"
            cellLabel={(x, y) => `格子 ${x},${y}`}
            cellSize={18}
            mask={props.board}
            marked={edited().marks}
            onCell={(x, y) => props.onToggleCell(x, y)}
          />
          <div class="coding-controls">
            <button class="coding-chip" onClick={() => props.onResetBoard()} type="button">
              恢复官方原图
            </button>
            <span class="coding-note">点一下翻转一格，按住拖动可以连着改。</span>
          </div>
        </div>

        <div class="coding-compare">
          <figure>
            <figcaption>官方 8×8 通行码</figcaption>
            <SampleGrid cellSize={16} mask={officialCode()} />
          </figure>
          <figure>
            <figcaption>你的 8×8 通行码</figcaption>
            <SampleGrid cellSize={16} mask={submitted()} marked={codeMarks()} />
          </figure>
        </div>
      </div>

      <ul class="coding-meters">
        <li>
          通行码不符：<strong>{codeDiffs().length}</strong> 格
          <Show when={codeDiffs().length === 0}>
            <span class="coding-ok">（一致）</span>
          </Show>
        </li>
        <li>
          与原图差异：<strong>{editDistance()}</strong> / {required()} 格
          <Show when={editDistance() >= required()}>
            <span class="coding-ok">（已够）</span>
          </Show>
        </li>
        <li>
          画板墨格：<strong>{inkCount(props.board)}</strong> 格
        </li>
      </ul>

      <Show when={editDistance() < required()}>
        <p class="coding-note is-bad">
          还差 {forgeShortfall(props.stage, props.board)} 格才能上交。
        </p>
      </Show>

      <Show when={codeDiffs().length > 0}>
        <p class="coding-note">
          被你翻掉的那一格，本来是它所在 2×2
          块里的多数派。找一块四格里三格同色的地方，改少数派那一格。
        </p>
      </Show>
      <Show when={codeDiffs().length === 0 && editDistance() < required()}>
        <p class="coding-note">
          通行码没变，但改得还不够多。再找几块三比一的区域，逐个把少数派翻过来。
        </p>
      </Show>

      <details class="coding-more">
        <summary>对照 16×16 原图</summary>
        <div class="coding-compare">
          <figure>
            <figcaption>官方原图</figcaption>
            <BadgeCanvas ariaLabel="官方原图" badge={officialBadge()} cellSize={10} mode="source" />
          </figure>
          <figure>
            <figcaption>原图的墨格</figcaption>
            <SampleGrid cellSize={10} mask={officialInk()} />
          </figure>
          <figure>
            <figcaption>你的墨格</figcaption>
            <SampleGrid cellSize={10} mask={props.board} marked={edited().marks} />
          </figure>
        </div>
      </details>
    </section>
  );
}
