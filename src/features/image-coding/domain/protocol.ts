/**
 * Wire protocol between the image-coding UI and the judge.
 *
 * Every submission is pure data — an integer side, a packed 16×16 mask, a toner
 * subset, a mapping table, or a width/height/depth triple. No student code is
 * ever executed, in the browser or on the server, so the same modules can grade
 * a classroom showcase and a signed-in student.
 */

import type { CodingMode } from "./stages.ts";

/** A 0/1 grid in transport form: one bit per cell, MSB first, base64. */
export type PackedBits = { width: number; height: number; b64: string };

export type CollisionPair = { aId: string; aLabel: string; bId: string; bLabel: string };

export type EvidenceCard = {
  id: string;
  label: string;
  /** The 16×16 original (ink mask). */
  full: PackedBits;
  /** The reduced grid the receiver actually saw. */
  small: PackedBits;
  /** Printed (toner-space) grid, present from stage 3 on. */
  color?: PackedBits;
};

export type CollisionEvidence = {
  a: EvidenceCard;
  b: EvidenceCard;
  /** Where the two originals disagree, plus how many pixels. */
  diff: { x0: number; y0: number; x1: number; y1: number; pixels: number } | null;
};

export type ForgeReport = {
  /** The official 8×8 pass code. */
  officialSignature: PackedBits;
  /** The 8×8 code your board reduces to. */
  submittedSignature: PackedBits;
  /** Cell indices (0..63) of the 8×8 code that disagree. */
  signatureDiffs: number[];
  /** Hamming distance between your board and the official artwork. */
  editDistance: number;
  editRequired: number;
  /** 16×16 bitmap of the cells you changed. */
  editedPixels: PackedBits;
};

export type PaletteReport = {
  territories: { toner: number; colorIndices: number[] }[];
  merged: { aIndex: number; bIndex: number; toner: number }[];
  tonersUsed: number[];
  /** Effective mapping table (8 entries) and, for stage 4, the default one. */
  table: number[];
  defaultTable: number[] | null;
  overrides: number | null;
};

export type BitBudgetReport = {
  width: number;
  height: number;
  bits: 1 | 2 | 3;
  cells: number;
  levels: number;
  used: number;
  limit: number;
  /** One w×h level grid per badge id. */
  grids: Record<string, PackedBits>;
};

export type BudgetReadout = { used: number; limit: number; withinBudget: boolean; label: string };

export type ImageCodingJudgeResult = {
  kind: CodingMode;
  stageIndex: number;
  passed: boolean;
  accuracy: number;
  identified: number;
  total: number;
  requiredAccuracy: 1;
  budget: BudgetReadout;
  collisions: CollisionPair[];
  evidence: CollisionEvidence | null;
  forge: ForgeReport | null;
  palette: PaletteReport | null;
  budgetReport: BitBudgetReport | null;
  submissionId: string;
  currentStage: number;
  passedStages: number[];
};

/** The five submission bodies, discriminated by stage. */
export type ImageCodingSubmission =
  | { stageIndex: 1; n: number }
  | { stageIndex: 2; board: PackedBits }
  | { stageIndex: 3; toners: number[] }
  | { stageIndex: 4; table: number[] }
  | { stageIndex: 5; width: number; height: number; bits: 1 | 2 | 3 };
