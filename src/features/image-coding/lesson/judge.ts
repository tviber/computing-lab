import { badgeToMask, type BadgeEntry } from "../domain/badge.ts";
import {
  bitmaskFromBase64,
  bitmaskToBase64,
  diffBounds,
  hamming,
  type BitMask,
} from "../domain/bits.ts";
import { downsampleMask } from "../domain/downsample.ts";
import { officialBadge, officialSignature } from "../domain/fixtures.ts";
import { TONER_COUNT } from "../domain/palette.ts";
import {
  countOverrides,
  nnTable,
  quantizeBadge,
  sanitizeSubset,
  sanitizeTable,
  sanitizeTransfer,
  sanitizeSide,
  usedToners,
} from "../domain/quantize.ts";
import {
  levelCount,
  signatureKey,
  budgetSignature,
  maskSignatureAt,
  tonerSignature,
} from "../domain/signature.ts";
import {
  encodeEvidence,
  encodePrintedEvidence,
  judgeAndCollisions,
  type GalleryEntry,
} from "../domain/recognize.ts";
import { mergedColorPairs, territories } from "../domain/territories.ts";
import { codingStageUnlocked, getCodingStage, type CodingStageDef } from "../domain/stages.ts";
import type {
  BitBudgetReport,
  ForgeReport,
  ImageCodingJudgeResult,
  PackedBits,
  PaletteReport,
} from "../domain/protocol.ts";
import { gateStage, type JudgeProject, type LabJudgeError } from "../../../shared/lab/judging.ts";

type Evaluation = {
  result: ImageCodingJudgeResult;
  score: number;
  total: number;
  passed: boolean;
  stage: CodingStageDef;
};

function packMask(mask: BitMask): PackedBits {
  return { width: mask.width, height: mask.height, b64: bitmaskToBase64(mask) };
}

function printedMask(entry: GalleryEntry, table: readonly number[]): BitMask {
  return badgeToMask(quantizeBadge(entry.badge, table));
}

function shell(
  stage: CodingStageDef,
  project: JudgeProject<unknown>,
  fields: Partial<ImageCodingJudgeResult> &
    Pick<ImageCodingJudgeResult, "passed" | "identified" | "total" | "budget">,
): ImageCodingJudgeResult {
  return {
    kind: stage.mode,
    stageIndex: stage.index,
    accuracy: fields.total ? fields.identified / fields.total : 0,
    requiredAccuracy: 1,
    collisions: [],
    evidence: null,
    forge: null,
    palette: null,
    budgetReport: null,
    submissionId: "",
    currentStage: project.currentStage,
    passedStages: project.passedStages,
    ...fields,
  };
}

function stageOne(
  stage: CodingStageDef,
  project: JudgeProject<unknown>,
  raw: unknown,
  gallery: readonly GalleryEntry[],
): Evaluation | LabJudgeError {
  const n = sanitizeSide((raw as { n?: unknown } | null)?.n);
  if (n === null) return { error: "invalid-side", status: 400 };
  const signatureOf = (entry: GalleryEntry) =>
    signatureKey(maskSignatureAt(badgeToMask(entry.badge), n));
  const { report, collisions } = judgeAndCollisions(gallery, signatureOf);
  const first = collisions[0];
  const a = first ? gallery.find((entry) => entry.id === first.aId) : undefined;
  const b = first ? gallery.find((entry) => entry.id === first.bId) : undefined;
  const evidence =
    a && b
      ? encodeEvidence(
          a,
          b,
          downsampleMask(badgeToMask(a.badge), n, n),
          downsampleMask(badgeToMask(b.badge), n, n),
          diffBounds(badgeToMask(a.badge), badgeToMask(b.badge)),
        )
      : null;
  const cells = n * n;
  const withinBudget = cells <= (stage.cellBudget ?? 256);
  const passed = withinBudget && report.identified === report.total;
  const result = shell(stage, project, {
    passed,
    identified: report.identified,
    total: report.total,
    budget: { used: cells, limit: stage.cellBudget ?? 256, withinBudget, label: "格子" },
    collisions,
    evidence,
  });
  return { result, score: report.identified, total: report.total, passed, stage };
}

function stageTwo(
  stage: CodingStageDef,
  project: JudgeProject<unknown>,
  raw: unknown,
): Evaluation | LabJudgeError {
  const packed = (raw as { board?: unknown } | null)?.board;
  const board = readBoard(packed);
  if (!board) return { error: "invalid-board", status: 400 };
  const officialMask = badgeToMask(officialBadge());
  const target = officialSignature();
  const submitted = downsampleMask(board, 8, 8);
  const signatureDiffs: number[] = [];
  for (let i = 0; i < target.cells.length; i += 1) {
    if (target.cells[i] !== submitted.cells[i]) signatureDiffs.push(i);
  }
  const editDistance = hamming(board, officialMask);
  const editRequired = stage.editRequired ?? 8;
  const withinBudget = editDistance >= editRequired;
  const passed = signatureDiffs.length === 0 && withinBudget;
  const editedCells = new Uint8Array(board.cells.length);
  for (let i = 0; i < board.cells.length; i += 1) {
    editedCells[i] = board.cells[i] === officialMask.cells[i] ? 0 : 1;
  }
  const forge: ForgeReport = {
    officialSignature: packMask(target),
    submittedSignature: packMask(submitted),
    signatureDiffs,
    editDistance,
    editRequired,
    editedPixels: packMask({ width: 16, height: 16, cells: editedCells }),
  };
  const total = 1;
  const result = shell(stage, project, {
    passed,
    identified: passed ? 1 : 0,
    total,
    budget: { used: editDistance, limit: editRequired, withinBudget, label: "改动格" },
    forge,
  });
  return { result, score: passed ? 1 : 0, total, passed, stage };
}

function readBoard(packed: unknown): BitMask | null {
  if (!packed || typeof packed !== "object") return null;
  const { width, height, b64 } = packed as { width?: unknown; height?: unknown; b64?: unknown };
  if (width !== 16 || height !== 16 || typeof b64 !== "string" || b64.length > 64) return null;
  return bitmaskFromBase64(16, 16, b64);
}

function stageThree(
  stage: CodingStageDef,
  project: JudgeProject<unknown>,
  raw: unknown,
  gallery: readonly GalleryEntry[],
): Evaluation | LabJudgeError {
  const toners = sanitizeSubset((raw as { toners?: unknown } | null)?.toners);
  if (!toners || toners.length === 0) return { error: "invalid-toners", status: 400 };
  const table = nnTable(toners);
  const used = usedToners(table);
  const signatureOf = (entry: GalleryEntry) => signatureKey(tonerSignature(entry.badge, table));
  const { report, collisions } = judgeAndCollisions(gallery, signatureOf);
  const first = collisions[0];
  const a = first ? gallery.find((entry) => entry.id === first.aId) : undefined;
  const b = first ? gallery.find((entry) => entry.id === first.bId) : undefined;
  const evidence =
    a && b
      ? encodePrintedEvidence(
          a,
          b,
          downsampleMask(badgeToMask(a.badge), 8, 8),
          downsampleMask(badgeToMask(b.badge), 8, 8),
          printedMask(a, table),
          printedMask(b, table),
        )
      : null;
  const slots = stage.tonerSlots ?? TONER_COUNT;
  const withinBudget = used.length <= slots;
  const passed = withinBudget && report.identified === report.total;
  const palette: PaletteReport = {
    territories: territories(toners, table),
    merged: mergedColorPairs(table),
    tonersUsed: used,
    table,
    defaultTable: null,
    overrides: null,
  };
  const result = shell(stage, project, {
    passed,
    identified: report.identified,
    total: report.total,
    budget: { used: used.length, limit: slots, withinBudget, label: "已用墨粉槽" },
    collisions,
    evidence,
    palette,
  });
  return { result, score: report.identified, total: report.total, passed, stage };
}

function stageFour(
  stage: CodingStageDef,
  project: JudgeProject<unknown>,
  raw: unknown,
  gallery: readonly GalleryEntry[],
): Evaluation | LabJudgeError {
  const loadout = stage.fixedLoadout ?? [];
  const rawTable = (raw as { table?: unknown } | null)?.table;
  const table = sanitizeTable(rawTable, loadout);
  if (!table) {
    return sanitizeTable(rawTable) === null
      ? { error: "invalid-table", status: 400 }
      : { error: "toner-not-loaded", status: 400 };
  }
  const defaultTable = nnTable(loadout);
  const overrides = countOverrides(table, defaultTable);
  const signatureOf = (entry: GalleryEntry) => signatureKey(tonerSignature(entry.badge, table));
  const { report, collisions } = judgeAndCollisions(gallery, signatureOf);
  const first = collisions[0];
  const a = first ? gallery.find((entry) => entry.id === first.aId) : undefined;
  const b = first ? gallery.find((entry) => entry.id === first.bId) : undefined;
  const evidence =
    a && b
      ? encodePrintedEvidence(
          a,
          b,
          downsampleMask(badgeToMask(a.badge), 8, 8),
          downsampleMask(badgeToMask(b.badge), 8, 8),
          printedMask(a, table),
          printedMask(b, table),
        )
      : null;
  const limit = stage.overrideBudget ?? 4;
  const withinBudget = overrides <= limit;
  const passed = withinBudget && report.identified === report.total;
  const palette: PaletteReport = {
    territories: territories(loadout, table),
    merged: mergedColorPairs(table),
    tonersUsed: usedToners(table),
    table,
    defaultTable,
    overrides,
  };
  const result = shell(stage, project, {
    passed,
    identified: report.identified,
    total: report.total,
    budget: { used: overrides, limit, withinBudget, label: "改动条数" },
    collisions,
    evidence,
    palette,
  });
  return { result, score: report.identified, total: report.total, passed, stage };
}

function stageFive(
  stage: CodingStageDef,
  project: JudgeProject<unknown>,
  raw: unknown,
  gallery: readonly GalleryEntry[],
): Evaluation | LabJudgeError {
  const body = raw as { width?: unknown; height?: unknown; bits?: unknown } | null;
  const transfer = sanitizeTransfer(body?.width, body?.height, body?.bits);
  if (!transfer) return { error: "invalid-transfer", status: 400 };
  const levels = levelCount(transfer.bits);
  const sigById = new Map<string, ReturnType<typeof budgetSignature>>();
  const signatureOf = (entry: GalleryEntry) => {
    let sig = sigById.get(entry.id);
    if (!sig) {
      sig = budgetSignature(entry.badge, transfer.width, transfer.height, transfer.bits);
      sigById.set(entry.id, sig);
    }
    return signatureKey(sig);
  };
  const { report, collisions } = judgeAndCollisions(gallery, signatureOf);
  const first = collisions[0];
  const a = first ? gallery.find((entry) => entry.id === first.aId) : undefined;
  const b = first ? gallery.find((entry) => entry.id === first.bId) : undefined;
  const evidence =
    a && b
      ? encodeEvidence(
          a,
          b,
          downsampleMask(badgeToMask(a.badge), transfer.width, transfer.height),
          downsampleMask(badgeToMask(b.badge), transfer.width, transfer.height),
          null,
        )
      : null;
  const used = transfer.width * transfer.height * transfer.bits;
  const limit = stage.bitBudget ?? 256;
  const withinBudget = used <= limit;
  const passed = withinBudget && report.identified === report.total;

  const grids: Record<string, PackedBits> = {};
  const threshold = Math.ceil(levels / 2);
  const cellCount = transfer.width * transfer.height;
  for (const entry of gallery) {
    const signature = sigById.get(entry.id)!;
    const cells = new Uint8Array(cellCount);
    const lv = signature.levels;
    for (let i = 0; i < cellCount; i += 1) {
      const code = lv.charCodeAt(i);
      const level = code >= 48 && code <= 57 ? code - 48 : code - 87;
      cells[i] = level >= threshold ? 1 : 0;
    }
    grids[entry.id] = {
      width: transfer.width,
      height: transfer.height,
      b64: bitmaskToBase64({ width: transfer.width, height: transfer.height, cells }),
    };
  }
  const budgetReport: BitBudgetReport = {
    width: transfer.width,
    height: transfer.height,
    bits: transfer.bits,
    cells: cellCount,
    levels,
    used,
    limit,
    grids,
  };
  const result = shell(stage, project, {
    passed,
    identified: report.identified,
    total: report.total,
    budget: { used, limit, withinBudget, label: "比特" },
    collisions,
    evidence,
    budgetReport,
  });
  return { result, score: report.identified, total: report.total, passed, stage };
}

export function evaluateImageCodingSubmission(
  project: JudgeProject<unknown>,
  stageIndex: number,
  rawSubmission: unknown,
  gallery: readonly BadgeEntry[],
  options?: { bypassLock?: boolean },
): Evaluation | LabJudgeError {
  const gated = gateStage(
    getCodingStage(stageIndex),
    (stage) => codingStageUnlocked(project.passedStages, stage.index),
    options,
  );
  if ("error" in gated) return gated;
  const stage = gated.stage;
  const entries: GalleryEntry[] = gallery.map((entry) => ({
    id: entry.id,
    label: entry.label,
    badge: entry.badge,
  }));
  switch (stage.mode) {
    case "sampling":
      return stageOne(stage, project, rawSubmission, entries);
    case "forge":
      return stageTwo(stage, project, rawSubmission);
    case "pick":
      return stageThree(stage, project, rawSubmission, entries);
    case "free":
      return stageFour(stage, project, rawSubmission, entries);
    case "budget":
      return stageFive(stage, project, rawSubmission, entries);
  }
}
