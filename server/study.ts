/**
 * Teaching-effectiveness record: what the study layer persists besides the
 * judge verdict — attempt ordinals, KC evidence and hint opens.
 *
 * Everything here is deliberately append-only. A pass is one bit; deciding
 * whether it means "mastered" needs the attempts and help it took to get there,
 * and that history must survive resets of the draft.
 */

import type { DatabaseSync } from "node:sqlite";
import { newId } from "./db/client.ts";
import { parseKcEvidence } from "./knowledge.ts";
import type { KcEvidence } from "../src/shared/lab/knowledge.ts";

/** Upper bound on a hint level; also enforced by the route for a 400 response. */
export const MAX_HINT_LEVEL = 12;

/**
 * Append one hint disclosure open. Every open is kept as an event — re-reading
 * a hint is a real behaviour worth seeing — but the counts derived from them
 * are distinct levels, so folding a disclosure shut and open again does not
 * look like asking for a second hint.
 */
export function recordHint(
  db: DatabaseSync,
  project: { id: string; userId: string; labId: string },
  stageIndex: number,
  level: number,
): { recorded: boolean; hintsOpened: number } {
  const safeLevel = Math.trunc(level);
  if (!Number.isInteger(stageIndex) || stageIndex < 1) return { recorded: false, hintsOpened: 0 };
  if (!Number.isFinite(safeLevel) || safeLevel < 1 || safeLevel > MAX_HINT_LEVEL) {
    return { recorded: false, hintsOpened: hintLevels(db, project.id, stageIndex) };
  }
  db.prepare(
    `INSERT INTO hint_events (id, project_id, user_id, lab_id, stage_index, level)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(newId(), project.id, project.userId, project.labId, stageIndex, safeLevel);
  return { recorded: true, hintsOpened: hintLevels(db, project.id, stageIndex) };
}

/** Distinct hint levels a student has opened on a stage. */
function hintLevels(db: DatabaseSync, projectId: string, stageIndex: number): number {
  const row = db
    .prepare(
      `SELECT COUNT(DISTINCT level) AS count
       FROM hint_events WHERE project_id = ? AND stage_index = ?`,
    )
    .get(projectId, stageIndex) as { count: number } | undefined;
  return row?.count ?? 0;
}

/** Attempts and hint opens keyed by stage index, for the project payload. */
export function studyPayload(
  db: DatabaseSync,
  projectId: string,
): { attemptsByStage: Record<number, number>; hintsByStage: Record<number, number> } {
  const attemptsByStage: Record<number, number> = {};
  for (const row of db
    .prepare(
      "SELECT stage_index AS stageIndex, COUNT(*) AS count FROM submissions WHERE project_id = ? GROUP BY stage_index",
    )
    .all(projectId) as { stageIndex: number; count: number }[]) {
    attemptsByStage[row.stageIndex] = row.count;
  }
  const hintsByStage: Record<number, number> = {};
  for (const row of db
    .prepare(
      `SELECT stage_index AS stageIndex, COUNT(DISTINCT level) AS count
       FROM hint_events WHERE project_id = ? GROUP BY stage_index`,
    )
    .all(projectId) as { stageIndex: number; count: number }[]) {
    hintsByStage[row.stageIndex] = row.count;
  }
  return { attemptsByStage, hintsByStage };
}

export type SubmissionStudy = {
  attemptNo: number;
  kcEvidence: KcEvidence[];
  hintsOpened: number;
};

/**
 * The study fields of one submission, for the judge response. Returns
 * `undefined` for an unknown id so callers can spread it conditionally.
 */
export function studyMetaForSubmission(
  db: DatabaseSync,
  submissionId: string,
): SubmissionStudy | undefined {
  const row = db
    .prepare(
      `SELECT attempt_no AS attemptNo, kc_evidence AS kcEvidence,
              project_id AS projectId, stage_index AS stageIndex
       FROM submissions WHERE id = ?`,
    )
    .get(submissionId) as
    { attemptNo: number; kcEvidence: string; projectId: string; stageIndex: number } | undefined;
  if (!row) return undefined;
  return {
    attemptNo: row.attemptNo,
    kcEvidence: parseKcEvidence(safeParse(row.kcEvidence)),
    hintsOpened: hintLevels(db, row.projectId, row.stageIndex),
  };
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

/** Fallback for judges whose result omits `submissionId`. */
export function latestStudyMeta(
  db: DatabaseSync,
  projectId: string,
  stageIndex: number,
): SubmissionStudy | undefined {
  const row = db
    .prepare(
      "SELECT id FROM submissions WHERE project_id = ? AND stage_index = ? ORDER BY attempt_no DESC LIMIT 1",
    )
    .get(projectId, stageIndex) as { id: string } | undefined;
  return row ? studyMetaForSubmission(db, row.id) : undefined;
}
