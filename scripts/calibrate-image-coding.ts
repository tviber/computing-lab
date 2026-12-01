/**
 * Calibration harness for the image-coding lab.
 *
 * Prints the current state of every solvability assertion — the resolution
 * sweep for stage 1, the four-slot loadout sweep for stage 3, the override
 * sweep for stage 4 and the (w, h, bits) sweep for stage 5 — so the numbers in
 * `palette.ts` / `generateBadge.ts` can be re-fixed after any edit.
 *
 *   bun run scripts/calibrate-image-coding.ts
 *
 * The assertions themselves live in `domain/solvability.test.ts` (public eight)
 * and `server/judge/image-coding/judge.test.ts` (public + hidden sixteen); this
 * script only reports, it never grades.
 */

import {
  collidingPairsAt,
  minimalOverrides,
  minimalPassingSide,
  passingLoadout,
  passingTable,
  passingTransfer,
  transferPasses,
} from "../src/features/image-coding/domain/solvability.ts";
import {
  officialBadge,
  officialSignature,
  publicBadges,
} from "../src/features/image-coding/domain/fixtures.ts";
import { badgeToMask, type BadgeEntry } from "../src/features/image-coding/domain/badge.ts";
import { downsampleMask } from "../src/features/image-coding/domain/downsample.ts";
import { hamming } from "../src/features/image-coding/domain/bits.ts";
import { forgePlan } from "../src/features/image-coding/domain/solvability.ts";
import { nnTable, TONER_COUNT } from "../src/features/image-coding/domain/quantize.ts";
import { mergedColorPairs } from "../src/features/image-coding/domain/territories.ts";
import { judgeGallery } from "../src/features/image-coding/domain/recognize.ts";
import { signatureKey, tonerSignature } from "../src/features/image-coding/domain/signature.ts";

function head(title: string) {
  console.log(`\n=== ${title}`);
}

function reportStageOne(entries: BadgeEntry[]) {
  head("S1 采样：各 n 下的碰撞对数（0 = 已可区分）");
  for (const n of [2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16]) {
    console.log(`  n=${String(n).padStart(2)} → ${collidingPairsAt(entries, n)} 对碰撞`);
  }
  console.log(`  最小可行 n = ${minimalPassingSide(entries)}`);
}

function reportStageThree(entries: BadgeEntry[]) {
  head("S3 四槽：通过 / 失败解");
  const good = passingLoadout(entries, 4);
  console.log(`  通过解（≤4 槽）= ${good ? good.join(",") : "无"}`);
  const withMagenta = good ? null : null;
  void withMagenta;
  const magentaTrap = [0, 1, 2, 7];
  const table = nnTable(magentaTrap);
  const report = judgeGallery(entries, (entry) => signatureKey(tonerSignature(entry.badge, table)));
  console.log(
    `  装洋红 [${magentaTrap.join(",")}] → 识别 ${report.identified}/${report.total}；` +
      `合并对 ${
        mergedColorPairs(table)
          .map((pair) => `${pair.aIndex}/${pair.bIndex}`)
          .join(" ") || "无"
      }`,
  );
  const noMagenta = [0, 1, 2, 6];
  const plain = nnTable(noMagenta);
  const plainReport = judgeGallery(entries, (entry) =>
    signatureKey(tonerSignature(entry.badge, plain)),
  );
  console.log(
    `  不装洋红 [${noMagenta.join(",")}] → 识别 ${plainReport.identified}/${plainReport.total}；` +
      `靛青→${plain[1]} 紫檀→${plain[6]}`,
  );
}

function reportStageFour(entries: BadgeEntry[]) {
  head("S4 焊死粉盒 [0,1,2,3]：默认表与最少改动");
  const loadout = [0, 1, 2, 3];
  const base = nnTable(loadout);
  const report = judgeGallery(entries, (entry) => signatureKey(tonerSignature(entry.badge, base)));
  console.log(`  默认表 → 识别 ${report.identified}/${report.total}（默认表：${base.join(",")}）`);
  console.log(`  最少改动 = ${minimalOverrides(entries, loadout, 4)} 条`);
  const fixed = passingTable(entries, loadout, 4);
  console.log(`  一条通过表 = ${fixed ? fixed.join(",") : "无"}`);
}

function reportStageFive(entries: BadgeEntry[]) {
  head("S5 比特预算：合法传输点（≤256）");
  const good = passingTransfer(entries, 256);
  console.log(`  最小通过点 = ${good ? `${good.width}×${good.height}×${good.bits}` : "无"}`);
  for (const transfer of [
    { width: 16, height: 16, bits: 1 as const },
    { width: 8, height: 8, bits: 3 as const },
    { width: 16, height: 8, bits: 2 as const },
    { width: 10, height: 10, bits: 2 as const },
    { width: 12, height: 12, bits: 1 as const },
    { width: 13, height: 9, bits: 2 as const },
  ]) {
    const used = transfer.width * transfer.height * transfer.bits;
    console.log(
      `  ${transfer.width}×${transfer.height}×${transfer.bits} (${used} bit) → ${transferPasses(entries, transfer) ? "可区分" : "有碰撞"}`,
    );
  }
}

function reportStageTwo() {
  head("S2 伪造：官方 8×8 通行码与可翻格数");
  const official = officialBadge();
  const mask = badgeToMask(official);
  const plan = forgePlan(mask, 8);
  console.log(
    `  官方通行码 8×8 墨格 = ${[...officialSignature().cells].filter(Boolean).length}/64`,
  );
  console.log(`  可翻而通行码不变的格数 = ${plan.length}（需要 8）`);
  const board = { width: mask.width, height: mask.height, cells: mask.cells.slice() };
  for (const cell of plan) board.cells[cell.y * board.width + cell.x] ^= 1;
  console.log(
    `  验证：通行码一致 = ${hamming(downsampleMask(board, 8, 8), officialSignature()) === 0}；` +
      `改动 = ${hamming(board, mask)} 格`,
  );
}

function reportGallery(entries: BadgeEntry[]) {
  head("谱集");
  for (const entry of entries) {
    const ink = [...badgeToMask(entry.badge).cells].reduce<number>((sum, cell) => sum + cell, 0);
    console.log(`  ${entry.id} ${entry.label} 墨格 = ${ink}`);
  }
  console.log(`  粉架共 ${TONER_COUNT} 支`);
}

const entries = publicBadges();
reportGallery(entries);
reportStageOne(entries);
reportStageTwo();
reportStageThree(entries);
reportStageFour(entries);
reportStageFive(entries);
