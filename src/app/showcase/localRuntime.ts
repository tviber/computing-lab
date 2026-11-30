import { LabRuntimeError, type LabTransport } from "../../shared/lab/contracts";
import { MAX_HINT_LEVEL } from "../../shared/lab/knowledge";
import { LAB_IDS, type LabId } from "../../shared/lab/labMetadata";
import type { LabRuntime } from "../../shared/lab/runtime";
import type { LocalProject } from "./specs";

export const LOCAL_LEARNER_ID = "local-learner-v1";
const prefix = "computing-lab:project:v1:";

function read(storage: Storage, labId: LabId): LocalProject {
  const raw = storage.getItem(prefix + labId);
  if (raw) {
    try {
      const value = JSON.parse(raw) as LocalProject;
      if (
        value.labId === labId &&
        Array.isArray(value.passedStages) &&
        value.drafts &&
        value.draftRevisions &&
        Number.isInteger(value.projectGeneration)
      ) {
        // Projects written before the study record existed have no counters.
        value.attempts ??= {};
        if (!value.hintLevels) {
          // Older copies only counted opens; treat them as distinct levels so
          // the same student does not suddenly look like a hint abuser.
          value.hintLevels = {};
          for (const [stage, count] of Object.entries(value.hintsOpened ?? {})) {
            const opened = Number(count);
            if (Number.isInteger(opened) && opened > 0) {
              value.hintLevels[Number(stage)] = Array.from(
                { length: opened },
                (_, index) => index + 1,
              );
            }
          }
        }
        return value;
      }
    } catch {
      throw new LabRuntimeError(
        "invalid-local-project",
        "本地进度无法读取，请备份浏览器存储后重试。",
      );
    }
    throw new LabRuntimeError("invalid-local-project", "本地进度格式无效。");
  }
  return {
    ...(labId === "lunch-shift" ? { lunchRulesVersion: 1 } : {}),
    ...(labId === "decoding" ? { decodingRulesVersion: 3 } : {}),
    userId: LOCAL_LEARNER_ID,
    labId,
    currentStage: 1,
    passedStages: [],
    drafts: {},
    draftRevisions: {},
    projectGeneration: 0,
    unlockedSubmodules: [],
    runSummaries: {},
    attempts: {},
    hintLevels: {},
  };
}

export function createLocalTransport(storage: Storage): LabTransport {
  async function operate<T>(
    lab: string,
    operation: "load" | "save" | "judge" | "reset" | "guide" | "hint",
    body: Record<string, unknown> = {},
  ): Promise<T> {
    if (!LAB_IDS.includes(lab as LabId)) throw new LabRuntimeError("unknown-lab");
    const labId = lab as LabId;
    const { localSpecs } = await import("./specs");
    // KC catalogs are per-lab teaching copy, not boot data: load them with the
    // first judgement so none of the seven catalogs sits in the entry chunk.
    const evidenceOf = operation === "judge" ? (await import("./knowledge")).localEvidence : null;
    const spec = localSpecs[labId];
    const run = () => {
      const project = read(storage, labId);
      const payload = () => ({
        ...project,
        staffFreeNavigation: false,
        attemptsByStage: project.attempts ?? {},
        hintsByStage: Object.fromEntries(
          Object.entries(project.hintLevels ?? {}).map(([stage, levels]) => [
            Number(stage),
            levels.length,
          ]),
        ),
        ...spec.extras?.(project),
      });
      const persist = () => {
        try {
          storage.setItem(prefix + labId, JSON.stringify(project));
        } catch {
          throw new LabRuntimeError(
            "local-storage-full",
            "浏览器无法保存进度，请检查可用存储空间与网站权限。",
          );
        }
      };

      const migrationNotices = spec.migrate?.(project) ?? [];
      if (migrationNotices.length) persist();

      if (operation === "load") {
        const loadNotices = spec.onLoad?.(project) ?? [];
        if (loadNotices.length) persist();
        const draftNotices = [...migrationNotices, ...loadNotices];
        return { ...payload(), ...(draftNotices.length ? { draftNotices } : {}) };
      }

      if (operation === "guide") {
        spec.onAcknowledgeGuide?.(project);
        persist();
        return { ok: true };
      }

      if (operation === "save" && body.expectedGeneration !== project.projectGeneration) {
        return {
          applied: false,
          revision: project.draftRevisions[String(body.stageIndex)] ?? 0,
          ...spec.saveMetadata?.(project, false),
          projectGeneration: project.projectGeneration,
        };
      }

      const stage = Number(body.stageIndex);
      if (
        !(operation === "reset" && body.scope === "lab") &&
        !spec.stages.some((entry) => entry.index === stage)
      )
        throw new LabRuntimeError("invalid-stage");

      // Hints are append-only events, not progress: a stale tab may still
      // record that a student opened a disclosure after a reset elsewhere.
      if (operation === "hint") {
        const level = Number(body.level);
        // Same bound as the server route: a level no stage declares must be
        // rejected here too, or the two runtimes disagree on what is valid.
        if (!Number.isInteger(level) || level < 1 || level > MAX_HINT_LEVEL)
          throw new LabRuntimeError("invalid-hint-level");
        const opened = project.hintLevels?.[stage] ?? [];
        project.hintLevels = {
          ...(project.hintLevels ?? {}),
          [stage]: opened.includes(level) ? opened : [...opened, level].sort((a, b) => a - b),
        };
        persist();
        return { recorded: true, hintsOpened: project.hintLevels[stage].length };
      }

      if (body.expectedGeneration !== project.projectGeneration)
        throw new LabRuntimeError("stale-project-generation", "进度已在另一页面重置，请重新载入。");

      if (operation === "save") {
        const revision = project.draftRevisions[stage] ?? 0;
        if (body.expectedRevision !== revision || spec.hasSaveConflict?.(project, body)) {
          return {
            applied: false,
            revision,
            ...spec.saveMetadata?.(project, false),
            projectGeneration: project.projectGeneration,
          };
        }
        project.drafts[stage] = spec.sanitize(stage, body);
        project.draftRevisions[stage] = revision + 1;
        spec.onSave?.(project, stage, body);
        persist();
        return {
          applied: true,
          revision: project.draftRevisions[stage],
          ...spec.saveMetadata?.(project, true),
          projectGeneration: project.projectGeneration,
        };
      }

      if (operation === "reset") {
        if (body.scope !== "stage" && body.scope !== "lab")
          throw new LabRuntimeError("invalid-reset-scope");
        const affected = (index: number) =>
          body.scope === "lab" || (spec.affected?.(stage, index) ?? index >= stage);
        project.passedStages = project.passedStages.filter((index) => !affected(index));
        for (const entry of spec.stages) {
          if (!affected(entry.index)) continue;
          delete project.drafts[entry.index];
          project.draftRevisions[entry.index] = (project.draftRevisions[entry.index] ?? 0) + 1;
          delete project.runSummaries[`s${entry.index}`];
          const summaryKey = spec.summaryKeys?.[entry.index];
          if (summaryKey) delete project.runSummaries[summaryKey];
        }
        const draftNotices = spec.onReset?.(project, affected) ?? [];
        project.currentStage = spec.next(project.passedStages);
        project.projectGeneration += 1;
        persist();
        return { ...payload(), ...(draftNotices.length ? { draftNotices } : {}) };
      }

      const outcome = spec.evaluate(project, stage, body);
      if ("error" in outcome) throw new LabRuntimeError(String(outcome.error));
      if (outcome.passed) {
        project.passedStages = [...new Set([...project.passedStages, stage])].sort(
          (left, right) => left - right,
        );
        project.currentStage = spec.next(project.passedStages);
      }
      if (outcome.testSummary) {
        project.runSummaries[`s${stage}`] = outcome.testSummary;
        const summaryKey = spec.summaryKeys?.[stage];
        if (summaryKey) project.runSummaries[summaryKey] = outcome.testSummary;
      }
      // Attempt ordinal + KC evidence: the local copy keeps the same study
      // record the server writes, so both runtimes can answer "was this mastered?"
      const attemptNo = (project.attempts?.[stage] ?? 0) + 1;
      project.attempts = { ...(project.attempts ?? {}), [stage]: attemptNo };
      const kcEvidence = evidenceOf ? evidenceOf(labId, stage, outcome) : [];
      persist();
      return {
        ...outcome,
        submissionId: crypto.randomUUID(),
        currentStage: project.currentStage,
        passedStages: project.passedStages,
        attemptNo,
        kcEvidence,
        hintsOpened: project.hintLevels?.[stage]?.length ?? 0,
        ...spec.extras?.(project),
      };
    };

    return (
      typeof navigator !== "undefined" && navigator.locks
        ? await navigator.locks.request(prefix + labId, run)
        : run()
    ) as T;
  }

  return {
    load: (_scope, lab) => operate(lab, "load"),
    save: (_scope, lab, body) => operate(lab, "save", body),
    judge: (_scope, lab, body) => operate(lab, "judge", body),
    hint: (_scope, lab, body) => operate(lab, "hint", body),
    reset: (_scope, lab, body) => operate(lab, "reset", body),
    acknowledgeGuide: async () => {
      const { localSpecs } = await import("./specs");
      const entry = Object.entries(localSpecs).find(([, spec]) => spec.onAcknowledgeGuide);
      return entry ? operate(entry[0], "guide") : { ok: true };
    },
  };
}

export function createLocalRuntime(storage: Storage): LabRuntime {
  return {
    scopeId: "browser",
    learnerId: LOCAL_LEARNER_ID,
    ready: true,
    freeNavigation: false,
    transport: createLocalTransport(storage),
  };
}
