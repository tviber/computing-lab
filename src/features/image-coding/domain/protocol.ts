import type { CodingMode } from "./stages.ts";

export type PackedBits = { width: number; height: number; b64: string };

export type CollisionPair = { aId: string; aLabel: string; bId: string; bLabel: string };

export type EvidenceCard = {
  id: string;
  label: string;

  full: PackedBits;

  small: PackedBits;

  color?: PackedBits;
};

export type CollisionEvidence = {
  a: EvidenceCard;
  b: EvidenceCard;

  diff: { x0: number; y0: number; x1: number; y1: number; pixels: number } | null;
};

export type ForgeReport = {

  officialSignature: PackedBits;

  submittedSignature: PackedBits;

  signatureDiffs: number[];

  editDistance: number;
  editRequired: number;

  editedPixels: PackedBits;
};

export type PaletteReport = {
  territories: { toner: number; colorIndices: number[] }[];
  merged: { aIndex: number; bIndex: number; toner: number }[];
  tonersUsed: number[];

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

export type ImageCodingSubmission =
  | { stageIndex: 1; n: number }
  | { stageIndex: 2; board: PackedBits }
  | { stageIndex: 3; toners: number[] }
  | { stageIndex: 4; table: number[] }
  | { stageIndex: 5; width: number; height: number; bits: 1 | 2 | 3 };
