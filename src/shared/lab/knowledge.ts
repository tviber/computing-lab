/**
 * Knowledge-component (KC) evidence for the shared judge contract.
 *
 * A KC is "a unit of acquired knowledge that can be inferred from performance
 * on a set of related tasks" (Koedinger, Corbett & Perfetti, 2012). Every lab
 * declares which KCs a stage exercises in its own
 * `domain/knowledgeComponents.ts`; this module only owns the vocabulary and the
 * pure derivation rules, exactly like `judging.ts` owns the judge envelope.
 *
 * Two things follow from the catalog:
 *
 *  - A judge can report *which* KC the student failed, not just pass/fail.
 *  - A grader can tell a first-try pass from a pass after five attempts and
 *    three hints, which is the whole difference between "passed" and "mastered".
 *
 * The mastery rule is deliberately simple and local: it is a classroom signal,
 * not a psychometric claim. See docs/knowledge-components.md.
 */

/** How one attempt bears on one KC. */
export type KcStatus = "demonstrated" | "partial" | "missing";

/** Whether a pass is trustworthy evidence of mastery (see docs). */
export type MasteryVerdict = "secure" | "shaky" | "gap" | "unknown";

export type KnowledgeComponent = {
  /** Lab-namespaced id, e.g. `image-sampling.cell-budget`. */
  id: string;
  /** Short label a teacher can scan in a report. */
  label: string;
  /** One sentence: what a student who owns this KC can do. */
  summary: string;
  /**
   * `testSummary.parts` ids that demonstrate this KC. Labs whose judge summary
   * carries no parts omit this and map their own signals in `evidenceFor`.
   */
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
  /** One line the student or teacher can act on, e.g. "4 / 6 条短信分对". */
  detail?: string;
};

/**
 * The judge output a catalog may read. `testSummary` is the structured part
 * most judges already return; labs with richer results (sampling accuracy,
 * decoding counterexamples) read their own fields instead.
 */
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

/** `testSummary.parts`, normalized; `null` when the judge returns none. */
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

/**
 * Derive KC evidence from a judge's `testSummary.parts`.
 *
 * A KC without `partIds`, or whose parts are absent from this summary, falls
 * back to the stage verdict — honest but coarse, and marked as such so a
 * teacher report can tell the two apart.
 */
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

/** Stage-level evidence for labs that cannot yet split a stage into parts. */
export function evidenceFromVerdict(
  claim: StageKnowledgeClaim,
  passed: boolean,
  detail?: string,
): KcEvidence[] {
  return claim.kcs.map((kc) => ({
    kc: kc.id,
    label: kc.label,
    status: passed ? "demonstrated" : "missing",
    ...(detail ? { detail } : {}),
  }));
}

export type AttemptSignals = {
  /** Submissions on this stage, including the one being judged. */
  attempts: number;
  /** Hint disclosures opened on this stage. */
  hintsOpened: number;
};

/**
 * Turn the latest attempt's KC evidence plus its help-seeking signals into a
 * classroom verdict:
 *
 *  - `gap`     — at least one KC was not demonstrated;
 *  - `shaky`   — everything demonstrated, but only after 3+ attempts or 2+ hints;
 *  - `secure`  — demonstrated on the first two attempts with at most one hint;
 *  - `unknown` — no evidence recorded (old submissions).
 */
export function masteryOf(
  evidence: readonly KcEvidence[],
  signals: AttemptSignals,
): MasteryVerdict {
  if (evidence.length === 0) return "unknown";
  if (evidence.some((item) => item.status !== "demonstrated")) return "gap";
  return signals.attempts >= 3 || signals.hintsOpened >= 2 ? "shaky" : "secure";
}

export const MASTERY_LABELS: Record<MasteryVerdict, string> = {
  secure: "掌握",
  shaky: "勉强通过",
  gap: "未掌握",
  unknown: "无记录",
};

export const KC_STATUS_LABELS: Record<KcStatus, string> = {
  demonstrated: "已达成",
  partial: "部分达成",
  missing: "未达成",
};

/**
 * Highest hint level a stage may declare. Shared so the server route, the
 * local-first runtime and the unlock rule all reject the same out-of-range
 * value instead of one of them quietly accepting level 13.
 */
export const MAX_HINT_LEVEL = 12;

/** KCs a stage claims; empty when the stage is not annotated yet. */
export function stageClaim(
  catalog: KcCatalog,
  stageIndex: number,
): StageKnowledgeClaim | undefined {
  return catalog.stages.find((claim) => claim.stageIndex === stageIndex);
}
