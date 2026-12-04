import type { ReconcileDrafts } from "../../src/shared/lab/judging.ts";
export { gateStage } from "../../src/shared/lab/judging.ts";
export type { ReconcileDrafts } from "../../src/shared/lab/judging.ts";
import type { KcEvidence } from "../../src/shared/lab/knowledge.ts";
import type { DatabaseSync } from "node:sqlite";
import { newId, parseJsonColumn, prepareCached, withTransaction } from "../db/client.ts";

export type LabJudgeError = { error: string; status: number };

export type ProjectRow<TDraft = unknown> = {
  id: string;
  userId: string;
  classId: string;
  labId: string;
  currentStage: number;
  passedStages: number[];
  unlockedSubmodules: unknown[];
  drafts: Record<string, TDraft>;
  draftRevisions: Record<string, number>;
  projectGeneration: number;
};

export type DraftSaveResult = {
  applied: boolean;
  revision: number;
  projectGeneration?: number;
  componentsRevision?: number;
};

const COMPONENTS_REVISION_KEY = "components";

const SELECT_PROJECT_BY_USER_LAB_SQL =
  "SELECT * FROM student_projects WHERE user_id = ? AND lab_id = ?";
const INSERT_PROJECT_SQL =
  "INSERT OR IGNORE INTO student_projects (id, user_id, class_id, lab_id) VALUES (?, ?, ?, ?)";
const SELECT_DRAFT_STATE_SQL =
  "SELECT draft_graph, draft_revisions, project_generation FROM student_projects WHERE id = ?";
const UPDATE_DRAFT_ONLY_SQL =
  "UPDATE student_projects SET draft_graph = ?, draft_revisions = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?";
const UPDATE_DRAFT_WITH_LIBRARY_SQL =
  "UPDATE student_projects SET draft_graph = ?, draft_revisions = ?, unlocked_submodules = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?";
const SELECT_DRAFT_REVISIONS_SQL = "SELECT draft_revisions FROM student_projects WHERE id = ?";
const UPDATE_DRAFT_REVISIONS_SQL = "UPDATE student_projects SET draft_revisions = ? WHERE id = ?";
const COUNT_STAGE_SUBMISSIONS_SQL =
  "SELECT COUNT(*) AS count FROM submissions WHERE project_id = ? AND stage_index = ?";
const INSERT_SUBMISSION_SQL = `INSERT INTO submissions
       (id, project_id, user_id, lab_id, stage_index, snapshot_graph, score, total, passed,
        test_summary, attempt_no, kc_evidence)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const ADVANCE_STAGE_SQL = `UPDATE student_projects
       SET current_stage = ?, passed_stages = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ?`;
const ADVANCE_STAGE_WITH_LIB_SQL = `UPDATE student_projects
     SET current_stage = ?, passed_stages = ?, unlocked_submodules = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ?`;
const SELECT_PROJECT_BY_ID_SQL = "SELECT * FROM student_projects WHERE id = ?";

type RawProject = {
  id: string;
  user_id: string;
  class_id: string;
  lab_id: string;
  current_stage: number;
  passed_stages: string;
  unlocked_submodules: string;
  draft_graph: string;
  draft_revisions: string;
  project_generation: number;
};

function toProject<TDraft>(row: RawProject): ProjectRow<TDraft> {
  return {
    id: row.id,
    userId: row.user_id,
    classId: row.class_id,
    labId: row.lab_id,
    currentStage: row.current_stage,
    passedStages: parseJsonColumn<number[]>(row.passed_stages, []),
    unlockedSubmodules: parseJsonColumn<unknown[]>(row.unlocked_submodules, []),
    drafts: parseJsonColumn<Record<string, TDraft>>(row.draft_graph, {}),
    draftRevisions: toDraftRevisions(
      parseJsonColumn<Record<string, number | { revision?: unknown }>>(row.draft_revisions, {}),
    ),
    projectGeneration: row.project_generation ?? 0,
  };
}

function toDraftRevisions(
  raw: Record<string, number | { revision?: unknown }>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    const revision = typeof value === "number" ? value : Number(value?.revision);
    if (Number.isFinite(revision)) out[key] = revision;
  }
  return out;
}

export function getOrCreateProject<TDraft = unknown>(
  db: DatabaseSync,
  userId: string,
  classId: string,
  labId: string,
): ProjectRow<TDraft> {
  const selectStmt = prepareCached(db, SELECT_PROJECT_BY_USER_LAB_SQL);
  let row = selectStmt.get(userId, labId) as RawProject | undefined;
  if (!row) {
    prepareCached(db, INSERT_PROJECT_SQL).run(newId(), userId, classId, labId);
    row = selectStmt.get(userId, labId) as RawProject;
  }
  return toProject<TDraft>(row);
}

export function saveStageDraft<TDraft>(
  db: DatabaseSync,
  project: ProjectRow<TDraft>,
  stageIndex: number,
  draft: TDraft,
  extras?: {
    unlockedSubmodules?: unknown[];
    expectedRevision?: number;
    expectedComponentsRevision?: number;
    expectedGeneration?: number;
  },
): DraftSaveResult {
  const key = String(stageIndex);
  const expected = extras?.expectedRevision;
  return withTransaction(db, () => {
    const row = prepareCached(db, SELECT_DRAFT_STATE_SQL).get(project.id) as
      { draft_graph: string; draft_revisions: string; project_generation: number } | undefined;
    const storedGeneration = row?.project_generation ?? 0;
    const revisions = toDraftRevisions(
      parseJsonColumn<Record<string, number | { revision?: unknown }>>(row?.draft_revisions, {}),
    );
    const stored = revisions[key] ?? 0;
    const carriesLibrary = extras?.unlockedSubmodules !== undefined;
    const storedComponents = revisions[COMPONENTS_REVISION_KEY] ?? 0;
    if (
      extras?.expectedGeneration !== undefined &&
      storedGeneration !== extras.expectedGeneration
    ) {
      return {
        applied: false,
        revision: stored,
        projectGeneration: storedGeneration,
        ...(carriesLibrary ? { componentsRevision: storedComponents } : {}),
      };
    }
    if (expected !== undefined && stored !== expected) {
      return {
        applied: false,
        revision: stored,
        projectGeneration: storedGeneration,
        ...(carriesLibrary ? { componentsRevision: storedComponents } : {}),
      };
    }
    if (
      carriesLibrary &&
      (extras?.expectedComponentsRevision === undefined ||
        storedComponents !== extras.expectedComponentsRevision)
    ) {
      return {
        applied: false,
        revision: stored,
        projectGeneration: storedGeneration,
        componentsRevision: storedComponents,
      };
    }
    const revision = stored + 1;
    const drafts = {
      ...parseJsonColumn<Record<string, TDraft>>(row?.draft_graph, {}),
      [key]: draft,
    };
    revisions[key] = revision;
    if (!carriesLibrary) {
      prepareCached(db, UPDATE_DRAFT_ONLY_SQL).run(
        JSON.stringify(drafts),
        JSON.stringify(revisions),
        project.id,
      );
      return { applied: true, revision, projectGeneration: storedGeneration };
    }
    const componentsRevision = storedComponents + 1;
    revisions[COMPONENTS_REVISION_KEY] = componentsRevision;
    prepareCached(db, UPDATE_DRAFT_WITH_LIBRARY_SQL).run(
      JSON.stringify(drafts),
      JSON.stringify(revisions),
      JSON.stringify(extras.unlockedSubmodules),
      project.id,
    );
    return { applied: true, revision, projectGeneration: storedGeneration, componentsRevision };
  });
}

export function bumpComponentsRevision(db: DatabaseSync, projectId: string): number {
  const row = prepareCached(db, SELECT_DRAFT_REVISIONS_SQL).get(projectId) as
    { draft_revisions: string } | undefined;
  const revisions = toDraftRevisions(
    parseJsonColumn<Record<string, number | { revision?: unknown }>>(row?.draft_revisions, {}),
  );
  const next = (revisions[COMPONENTS_REVISION_KEY] ?? 0) + 1;
  revisions[COMPONENTS_REVISION_KEY] = next;
  prepareCached(db, UPDATE_DRAFT_REVISIONS_SQL).run(JSON.stringify(revisions), projectId);
  return next;
}

export function insertSubmission(
  db: DatabaseSync,
  entry: {
    projectId: string;
    userId: string;
    labId: string;
    stageIndex: number;
    snapshot: unknown;
    score: number;
    total: number;
    passed: boolean;
    testSummary: unknown;

    evidence?: readonly KcEvidence[];
  },
): string {
  const submissionId = newId();
  const previous = prepareCached(db, COUNT_STAGE_SUBMISSIONS_SQL).get(
    entry.projectId,
    entry.stageIndex,
  ) as { count: number } | undefined;
  const attemptNo = (previous?.count ?? 0) + 1;
  prepareCached(db, INSERT_SUBMISSION_SQL).run(
    submissionId,
    entry.projectId,
    entry.userId,
    entry.labId,
    entry.stageIndex,
    JSON.stringify(entry.snapshot),
    entry.score,
    entry.total,
    entry.passed ? 1 : 0,
    JSON.stringify(entry.testSummary),
    attemptNo,
    JSON.stringify(entry.evidence ?? []),
  );
  return submissionId;
}

export function advanceStage<TDraft>(
  db: DatabaseSync,
  project: ProjectRow<TDraft>,
  stageIndex: number,
  nextStage: (passedStages: readonly number[]) => number,
  extras?: { unlockedSubmodules?: unknown[] },
): { currentStage: number; passedStages: number[] } {
  const passedStages = [...new Set([...project.passedStages, stageIndex])].sort((a, b) => a - b);
  const currentStage = nextStage(passedStages);
  if (extras?.unlockedSubmodules === undefined) {
    prepareCached(db, ADVANCE_STAGE_SQL).run(
      currentStage,
      JSON.stringify(passedStages),
      project.id,
    );
    return { currentStage, passedStages };
  }
  prepareCached(db, ADVANCE_STAGE_WITH_LIB_SQL).run(
    currentStage,
    JSON.stringify(passedStages),
    JSON.stringify(extras.unlockedSubmodules),
    project.id,
  );
  return { currentStage, passedStages };
}

function repairedProject<TDraft>(
  project: ProjectRow<TDraft>,
  reconcile: ReconcileDrafts<TDraft>,
  originalLibrary: unknown[],
) {
  const { drafts, notices } = reconcile(
    project.drafts,
    project.unlockedSubmodules,
    originalLibrary,
  );
  const changed = Object.keys(drafts).filter((stage) => drafts[stage] !== project.drafts[stage]);
  const draftRevisions = { ...project.draftRevisions };
  for (const stage of changed) draftRevisions[stage] = (draftRevisions[stage] ?? 0) + 1;
  return { project: { ...project, drafts, draftRevisions }, notices, changed: changed.length > 0 };
}

export function loadRepairedProject<TDraft>(
  db: DatabaseSync,
  load: () => ProjectRow<TDraft>,
  reconcile: ReconcileDrafts<TDraft>,
) {
  // Fast read-only path: avoid acquiring a write lock when no repair is needed
  const stored = load();
  const initial = repairedProject(stored, reconcile, stored.unlockedSubmodules);
  if (!initial.changed) {
    return { project: initial.project, notices: initial.notices };
  }
  return withTransaction(db, () => {
    const fresh = load();
    const { project, changed, notices } = repairedProject(
      fresh,
      reconcile,
      fresh.unlockedSubmodules,
    );
    if (changed) {
      prepareCached(db, UPDATE_DRAFT_ONLY_SQL).run(
        JSON.stringify(project.drafts),
        JSON.stringify(project.draftRevisions),
        project.id,
      );
    }
    return { project, notices };
  });
}

export function resetLabProject<TDraft = unknown>(
  db: DatabaseSync,
  projectId: string,
  fromStage: number,
  preservedStages: number[],
  keepSubmodules?: (library: unknown[], preservesStage: (stage: number) => boolean) => unknown[],
  reconcileDrafts?: ReconcileDrafts<TDraft>,
): ProjectRow<TDraft> & { draftNotices: string[] } {
  return withTransaction(db, () => {
    const project = toProject<TDraft>(
      prepareCached(db, SELECT_PROJECT_BY_ID_SQL).get(projectId) as RawProject,
    );
    const preserved = new Set(preservedStages);
    const preservesStage = (stage: number) => preserved.has(stage);
    const drafts = Object.fromEntries(
      Object.entries(project.drafts).filter(([key]) => preservesStage(Number(key))),
    );
    const draftRevisions = Object.fromEntries(
      Object.entries(project.draftRevisions).filter(
        ([key]) =>
          preservesStage(Number(key)) || (preserved.size > 0 && key === COMPONENTS_REVISION_KEY),
      ),
    );
    const passedStages = project.passedStages.filter(preservesStage);
    const library =
      preserved.size === 0
        ? []
        : (keepSubmodules?.(project.unlockedSubmodules, preservesStage) ??
          project.unlockedSubmodules);
    const retained = { ...project, drafts, draftRevisions, unlockedSubmodules: library };
    const repaired = reconcileDrafts
      ? repairedProject(retained, reconcileDrafts, project.unlockedSubmodules)
      : { project: retained, notices: [] };
    const stageFilter =
      preserved.size === 0
        ? ""
        : ` AND stage_index NOT IN (${preservedStages.map(() => "?").join(", ")})`;
    db.prepare(`DELETE FROM submissions WHERE project_id = ?${stageFilter}`).run(
      projectId,
      ...preservedStages,
    );

    db.prepare(`DELETE FROM hint_events WHERE project_id = ?${stageFilter}`).run(
      projectId,
      ...preservedStages,
    );
    db.prepare(`DELETE FROM cpu_guided_first_answers WHERE project_id = ?${stageFilter}`).run(
      projectId,
      ...preservedStages,
    );
    const row = db
      .prepare(
        `UPDATE student_projects
       SET current_stage = ?,
           passed_stages = ?,
           unlocked_submodules = ?,
           draft_graph = ?,
           draft_revisions = ?,
           project_generation = project_generation + 1,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ? RETURNING *`,
      )
      .get(
        Math.min(project.currentStage, fromStage),
        JSON.stringify(passedStages),
        JSON.stringify(library),
        JSON.stringify(repaired.project.drafts),
        JSON.stringify(repaired.project.draftRevisions),
        projectId,
      ) as RawProject;
    return { ...toProject<TDraft>(row), draftNotices: repaired.notices };
  });
}

export function commitJudgeOutcome<
  TDraft,
  TResult extends { submissionId?: string; passedStages: number[]; currentStage: number },
>(
  db: DatabaseSync,
  project: ProjectRow<TDraft>,
  stageIndex: number,
  params: {
    result: TResult;
    snapshot: unknown;
    score: number;
    total: number;
    passed: boolean;
    testSummary: unknown;
    evidence: readonly KcEvidence[];
    nextStage: (passedStages: readonly number[]) => number;
  },
): TResult {
  withTransaction(db, () => {
    params.result.submissionId = insertSubmission(db, {
      projectId: project.id,
      userId: project.userId,
      labId: project.labId,
      stageIndex,
      snapshot: params.snapshot,
      score: params.score,
      total: params.total,
      passed: params.passed,
      testSummary: params.testSummary,
      evidence: params.evidence,
    });
    if (params.passed) {
      const progress = advanceStage(db, project, stageIndex, params.nextStage);
      params.result.passedStages = progress.passedStages;
      params.result.currentStage = progress.currentStage;
    }
  });
  return params.result;
}
