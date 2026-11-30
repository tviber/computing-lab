/**
 * Client-side KC registry for the local-first runtime. Same catalogs the
 * server uses, so a student who never signs in still sees the same evidence.
 */

import { calculatorKnowledge } from "../../features/calculator/domain/knowledgeComponents";
import { colorQuantizationKnowledge } from "../../features/color-quantization/domain/knowledgeComponents";
import { decodingKnowledge } from "../../features/decoding/domain/knowledgeComponents";
import { imageSamplingKnowledge } from "../../features/image-sampling/domain/knowledgeComponents";
import { logisticRegressionKnowledge } from "../../features/logistic-regression/domain/knowledgeComponents";
import { lunchShiftKnowledge } from "../../features/lunch-shift/domain/knowledgeComponents";
import { statsFoundationsKnowledge } from "../../features/stats-foundations/domain/knowledgeComponents";
import type { JudgeView, KcCatalog, KcEvidence } from "../../shared/lab/knowledge";
import type { LabId } from "../../shared/lab/labMetadata";

const CATALOGS: Partial<Record<LabId, KcCatalog>> = {
  calculator: calculatorKnowledge,
  decoding: decodingKnowledge,
  "lunch-shift": lunchShiftKnowledge,
  "stats-foundations": statsFoundationsKnowledge,
  "logistic-regression": logisticRegressionKnowledge,
  "image-sampling": imageSamplingKnowledge,
  "color-quantization": colorQuantizationKnowledge,
};

export function localEvidence(labId: LabId, stageIndex: number, judgment: JudgeView): KcEvidence[] {
  return CATALOGS[labId]?.evidenceFor(stageIndex, judgment) ?? [];
}
