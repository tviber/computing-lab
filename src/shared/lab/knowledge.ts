export type KcStatus = "demonstrated" | "partial" | "missing";

export type MasteryVerdict = "secure" | "shaky" | "gap" | "unknown";

export type KnowledgeComponent = {

  id: string;

  label: string;

  summary: string;

  partIds?: readonly string[];
};

export type StageKnowledgeClaim = {
  stageIndex: number;
  kcs: readonly KnowledgeComponent[];
};

export type KcEvidence = {
  kc: string;
  label: string;
  status: KcStatus;

  detail?: string;
};

export type JudgeView = {
  passed: boolean;
  testSummary?: unknown;
  [key: string]: unknown;
};

export type KcCatalog = {
  labId: string;
  stages: readonly StageKnowledgeClaim[];
  evidenceFor: (stageIndex: number, judgment: JudgeView) => KcEvidence[];
};

export type PartCheck = { id: string; ok: boolean; detail?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function partChecks(testSummary: unknown): PartCheck[] | null {
  if (!isRecord(testSummary)) return null;
  const raw = testSummary.parts;
  if (!Array.isArray(raw)) return null;
  const parts: PartCheck[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    if (typeof entry.id !== "string" || typeof entry.ok !== "boolean") continue;
    parts.push({
      id: entry.id,
      ok: entry.ok,
      ...(typeof entry.detail === "string" ? { detail: entry.detail } : {}),
    });
  }
  return parts;
}

function statusFromParts(mapped: readonly PartCheck[]): KcStatus {
  const passed = mapped.filter((part) => part.ok).length;
  if (passed === mapped.length) return "demonstrated";
  return passed === 0 ? "missing" : "partial";
}

function detailFromParts(mapped: readonly PartCheck[]): string | undefined {
  const failed = mapped.find((part) => !part.ok);
  if (!failed) return undefined;
  const passed = mapped.filter((part) => part.ok).length;
  const prefix = `${passed} / ${mapped.length} 项通过`;
  return failed.detail ? `${prefix}：${failed.detail}` : prefix;
}

export function evidenceFromParts(claim: StageKnowledgeClaim, judgment: JudgeView): KcEvidence[] {
  const parts = partChecks(judgment.testSummary) ?? [];
  return claim.kcs.map((kc) => {
    const mapped = kc.partIds ? parts.filter((part) => kc.partIds?.includes(part.id)) : [];
    if (mapped.length === 0) {
      return {
        kc: kc.id,
        label: kc.label,
        status: judgment.passed ? "demonstrated" : "missing",
        detail: judgment.passed ? "整关通过" : "整关未通过，未细分",
      };
    }
    const detail = detailFromParts(mapped);
    return {
      kc: kc.id,
      label: kc.label,
      status: statusFromParts(mapped),
      ...(detail ? { detail } : {}),
    };
  });
}

export type AttemptSignals = {

  attempts: number;

  hintsOpened: number;
};

export function masteryOf(
  evidence: readonly KcEvidence[],
  signals: AttemptSignals,
): MasteryVerdict {
  if (evidence.length === 0) return "unknown";
  if (evidence.some((item) => item.status !== "demonstrated")) return "gap";
  return signals.attempts >= 3 || signals.hintsOpened >= 2 ? "shaky" : "secure";
}

export const MAX_HINT_LEVEL = 12;
