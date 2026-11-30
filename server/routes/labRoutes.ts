import { Hono, type Context } from "hono";
import type { DatabaseSync } from "node:sqlite";
import type { SessionUser } from "../auth/session.ts";
import {
  jsonError,
  requireMembership,
  type AppVariables,
  type GuardFailure,
  type Membership,
} from "../http/context.ts";
import { readJsonObject } from "../http/validation.ts";
import {
  getOrCreateProject,
  loadRepairedProject,
  resetLabProject,
  type DraftSaveResult,
  type LabJudgeError,
  type ProjectRow,
  type ReconcileDrafts,
} from "../judge/pipeline.ts";
import { canAccessLab } from "../labs.ts";
import {
  latestStudyMeta,
  MAX_HINT_LEVEL,
  recordHint,
  studyMetaForSubmission,
  studyPayload,
} from "../study.ts";

type LabContext = Context<{ Variables: AppVariables }>;
type LabAuth = { user: SessionUser; membership: Membership };

function isStaffUser(user: SessionUser): boolean {
  return user.role === "teacher" || user.role === "admin";
}

type LabSpec<TDraft, TOutcome> = {
  labId: string;
  stageCount: number;
  optionalStageIndexes?: number[];
  usesComponents?: boolean;
  staffNavigation?: boolean;
  stageAffectedByReset?: (fromStage: number, stageIndex: number) => boolean;
  keepSubmodulesOnReset?: (
    library: unknown[],
    preservesStage: (stage: number) => boolean,
  ) => unknown[];
  reconcileDrafts?: ReconcileDrafts<TDraft>;
  projectExtras?: (
    db: DatabaseSync,
    project: ProjectRow<TDraft>,
    options: { staff: boolean },
  ) => Record<string, unknown>;
  saveDraft: (
    db: DatabaseSync,
    project: ProjectRow<TDraft>,
    stageIndex: number,
    body: Record<string, unknown>,
    expectedRevision: number,
    expectedComponentsRevision?: number,
    expectedGeneration?: number,
  ) => DraftSaveResult | LabJudgeError;
  judge: (
    db: DatabaseSync,
    project: ProjectRow<TDraft>,
    stageIndex: number,
    body: Record<string, unknown>,
    options: { staff: boolean },
  ) => TOutcome | LabJudgeError;
};

export function labRoutes<TDraft, TOutcome extends object>(
  spec: LabSpec<TDraft, TOutcome>,
): Hono<{ Variables: AppVariables }> {
  const app = new Hono<{ Variables: AppVariables }>();

  const requireAccess = (c: LabContext): LabAuth | GuardFailure => {
    const auth = requireMembership(c);
    if ("error" in auth) return auth;
    if (!canAccessLab(c.get("db"), spec.labId, auth.user)) {
      return { error: "lab-not-available", status: 403 };
    }
    return auth;
  };

  const projectOf = (db: DatabaseSync, auth: LabAuth) =>
    getOrCreateProject<TDraft>(db, auth.user.id, auth.membership.classId, spec.labId);

  const canNavigateFreely = (auth: LabAuth) =>
    spec.staffNavigation !== false && isStaffUser(auth.user);

  const projectPayload = (db: DatabaseSync, auth: LabAuth, project: ProjectRow<TDraft>) => {
    const staff = canNavigateFreely(auth);
    return {
      labId: project.labId,
      currentStage: project.currentStage,
      passedStages: project.passedStages,
      drafts: project.drafts,
      draftRevisions: project.draftRevisions,
      projectGeneration: project.projectGeneration,
      staffFreeNavigation: staff,
      ...studyPayload(db, project.id),
      ...(spec.projectExtras?.(db, project, { staff }) ?? {}),
    };
  };

  const stageIndexOf = (body: unknown): number | null => {
    const rawStageIndex = (body as { stageIndex?: unknown } | null)?.stageIndex;
    if (typeof rawStageIndex !== "number") return null;
    const stageIndex = rawStageIndex;
    return Number.isInteger(stageIndex) &&
      stageIndex >= 1 &&
      (stageIndex <= spec.stageCount || spec.optionalStageIndexes?.includes(stageIndex) === true)
      ? stageIndex
      : null;
  };

  const parseRequiredGeneration = (body: unknown): number | null => {
    const raw = (body as { expectedGeneration?: unknown } | null)?.expectedGeneration;
    return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 ? raw : null;
  };

  app.get("/project", (c) => {
    const auth = requireAccess(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const load = () => projectOf(db, auth);
    if (!spec.reconcileDrafts) return c.json(projectPayload(db, auth, load()));
    const { project, notices } = loadRepairedProject(db, load, spec.reconcileDrafts);
    return c.json({
      ...projectPayload(db, auth, project),
      ...(notices.length ? { draftNotices: notices } : {}),
    });
  });

  app.post("/reset", async (c) => {
    const auth = requireAccess(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const body = await readJsonObject(c);
    if (body?.scope !== "lab" && body?.scope !== "stage") {
      return jsonError(c, 400, "invalid-reset-scope");
    }
    const fromStage =
      body.scope === "lab"
        ? 1
        : typeof body.stageIndex === "number" &&
            body.stageIndex >= 1 &&
            Number.isInteger(body.stageIndex) &&
            (body.stageIndex <= spec.stageCount ||
              spec.optionalStageIndexes?.includes(body.stageIndex) === true)
          ? body.stageIndex
          : null;
    if (fromStage === null) return jsonError(c, 400, "invalid-stage");
    const expectedGeneration = parseRequiredGeneration(body);
    if (body.expectedGeneration !== undefined && expectedGeneration === null) {
      return jsonError(c, 400, "invalid-generation");
    }
    const db = c.get("db");
    const project = projectOf(db, auth);
    if (expectedGeneration !== null && expectedGeneration !== project.projectGeneration) {
      return jsonError(c, 409, "stale-project-generation");
    }
    const preservedStages =
      body.scope === "lab"
        ? []
        : [
            ...new Set([
              ...Array.from({ length: spec.stageCount }, (_, index) => index + 1),
              ...(spec.optionalStageIndexes ?? []),
            ]),
          ]
            .sort((left, right) => left - right)
            .filter(
              (stage) => !(spec.stageAffectedByReset?.(fromStage, stage) ?? stage >= fromStage),
            );
    const reset = resetLabProject<TDraft>(
      db,
      project.id,
      fromStage,
      preservedStages,
      spec.keepSubmodulesOnReset,
      spec.reconcileDrafts,
    );
    return c.json({
      ...projectPayload(db, auth, reset),
      ...(reset.draftNotices.length ? { draftNotices: reset.draftNotices } : {}),
    });
  });

  app.put("/draft", async (c) => {
    const auth = requireAccess(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const body = await readJsonObject(c);
    const stageIndex = stageIndexOf(body);
    if (stageIndex === null || !body) return jsonError(c, 400, "invalid-stage");
    const rawExpected = body.expectedRevision;
    const expectedRevision = rawExpected === null ? 0 : rawExpected;
    if (
      typeof expectedRevision !== "number" ||
      !Number.isInteger(expectedRevision) ||
      expectedRevision < 0
    ) {
      return jsonError(c, 400, "invalid-revision");
    }
    const rawExpectedComponents = body.expectedComponentsRevision;
    const expectedComponentsRevision = rawExpectedComponents === null ? 0 : rawExpectedComponents;
    if (spec.usesComponents && body.components !== undefined) {
      if (
        typeof expectedComponentsRevision !== "number" ||
        !Number.isInteger(expectedComponentsRevision) ||
        expectedComponentsRevision < 0
      ) {
        return jsonError(c, 400, "invalid-revision");
      }
    }
    const expectedGeneration = parseRequiredGeneration(body);
    if (expectedGeneration === null) return jsonError(c, 400, "invalid-generation");
    const db = c.get("db");
    const result = spec.saveDraft(
      db,
      projectOf(db, auth),
      stageIndex,
      body,
      expectedRevision,
      expectedComponentsRevision as number | undefined,
      expectedGeneration,
    );
    if ("error" in result) return jsonError(c, result.status, result.error);
    return c.json({
      ok: true,
      applied: result.applied,
      revision: result.revision,
      ...(result.projectGeneration !== undefined
        ? { projectGeneration: result.projectGeneration }
        : {}),
      ...(result.componentsRevision !== undefined
        ? { componentsRevision: result.componentsRevision }
        : {}),
      savedAt: new Date().toISOString(),
    });
  });

  app.post("/hint", async (c) => {
    const auth = requireAccess(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const body = await readJsonObject(c);
    const stageIndex = stageIndexOf(body);
    if (stageIndex === null || !body) return jsonError(c, 400, "invalid-stage");
    const level = body.level;
    if (
      typeof level !== "number" ||
      !Number.isInteger(level) ||
      level < 1 ||
      level > MAX_HINT_LEVEL
    ) {
      return jsonError(c, 400, "invalid-hint-level");
    }
    const db = c.get("db");
    const project = projectOf(db, auth);
    return c.json(recordHint(db, project, stageIndex, level));
  });

  app.post("/judge", async (c) => {
    const auth = requireAccess(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const body = await readJsonObject(c);
    const stageIndex = stageIndexOf(body);
    if (stageIndex === null || !body) return jsonError(c, 400, "invalid-stage");
    const expectedGeneration = parseRequiredGeneration(body);
    if (expectedGeneration === null) return jsonError(c, 400, "invalid-generation");
    const db = c.get("db");
    const project = projectOf(db, auth);
    if (project.projectGeneration !== expectedGeneration) {
      return jsonError(c, 409, "stale-project-generation");
    }
    const outcome = spec.judge(db, project, stageIndex, body, {
      staff: canNavigateFreely(auth),
    });
    if ("error" in outcome) {
      return jsonError(c, (outcome as LabJudgeError).status, (outcome as LabJudgeError).error);
    }
    // Attach the study record the judge just wrote: which attempts this was,
    // which KCs it demonstrated, and how much help it took.
    const submissionId = (outcome as { submissionId?: unknown }).submissionId;
    const study =
      typeof submissionId === "string" && submissionId
        ? studyMetaForSubmission(db, submissionId)
        : latestStudyMeta(db, project.id, stageIndex);
    return c.json({ ...outcome, ...(study ?? {}) });
  });

  return app;
}
