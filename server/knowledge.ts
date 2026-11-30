/**
 * Server-side KC registry: lab id → catalog. Mirrors `server/labs.ts` — the
 * catalogs live in the feature domain modules, the registry lives here.
 */

import { calculatorKnowledge } from "../src/features/calculator/domain/knowledgeComponents.ts";
import { colorQuantizationKnowledge } from "../src/features/color-quantization/domain/knowledgeComponents.ts";
import { decodingKnowledge } from "../src/features/decoding/domain/knowledgeComponents.ts";
import { imageSamplingKnowledge } from "../src/features/image-sampling/domain/knowledgeComponents.ts";
import { logisticRegressionKnowledge } from "../src/features/logistic-regression/domain/knowledgeComponents.ts";
import { lunchShiftKnowledge } from "../src/features/lunch-shift/domain/knowledgeComponents.ts";
import { statsFoundationsKnowledge } from "../src/features/stats-foundations/domain/knowledgeComponents.ts";
import type {
  JudgeView,
  KcCatalog,
  KcEvidence,
  KcStatus,
  StageKnowledgeClaim,
} from "../src/shared/lab/knowledge.ts";

const CATALOGS: Record<string, KcCatalog> = {
  calculator: calculatorKnowledge,
  decoding: decodingKnowledge,
  "lunch-shift": lunchShiftKnowledge,
  "stats-foundations": statsFoundationsKnowledge,
  "logistic-regression": logisticRegressionKnowledge,
  "image-sampling": imageSamplingKnowledge,
  "color-quantization": colorQuantizationKnowledge,
};

export function knowledgeCatalogFor(labId: string): KcCatalog | undefined {
  return CATALOGS[labId];
}

export function stageKnowledge(labId: string, stageIndex: number): StageKnowledgeClaim | undefined {
  return CATALOGS[labId]?.stages.find((claim) => claim.stageIndex === stageIndex);
}

/** Every KC of a lab, flattened — used by the teacher report. */
export function allKnowledge(labId: string): StageKnowledgeClaim[] {
  return [...(CATALOGS[labId]?.stages ?? [])];
}

function isJudgeView(value: unknown): value is JudgeView {
  if (typeof value !== "object" || value === null) return false;
  return typeof (value as { passed?: unknown }).passed === "boolean";
}

/**
 * Derive KC evidence for one judge result. Judges pass their full result so a
 * catalog can read lab-specific fields (`accuracy`, `report`, …), not only
 * `testSummary`. Unknown labs return `[]` rather than guessing.
 */
export function judgeEvidence(labId: string, stageIndex: number, result: unknown): KcEvidence[] {
  const catalog = CATALOGS[labId];
  if (!catalog || !isJudgeView(result)) return [];
  return catalog.evidenceFor(stageIndex, result);
}

/** Validate evidence parsed back out of a submissions row. */
export function parseKcEvidence(raw: unknown): KcEvidence[] {
  if (!Array.isArray(raw)) return [];
  const evidence: KcEvidence[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    const kc = record.kc;
    const label = record.label;
    const status = record.status;
    if (typeof kc !== "string" || typeof label !== "string") continue;
    if (status !== "demonstrated" && status !== "partial" && status !== "missing") continue;
    evidence.push({
      kc,
      label,
      status: status as KcStatus,
      ...(typeof record.detail === "string" ? { detail: record.detail } : {}),
    });
  }
  return evidence;
}
