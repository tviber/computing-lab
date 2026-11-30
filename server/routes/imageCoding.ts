import { IMAGE_CODING_STAGES } from "../../src/features/image-coding/domain/stages.ts";
import type { ImageCodingJudgeResult } from "../../src/features/image-coding/domain/protocol.ts";
import { sanitizeDraft, type StageDraft } from "../../src/features/image-coding/lesson/state.ts";
import { judgeImageCoding } from "../judge/image-coding/judge.ts";
import { saveStageDraft } from "../judge/pipeline.ts";
import { labRoutes } from "./labRoutes.ts";

/** `/api/labs/image-coding` — draft sync plus the five stage judges. */
export function imageCodingRoutes() {
  return labRoutes<StageDraft, ImageCodingJudgeResult>({
    labId: "image-coding",
    stageCount: IMAGE_CODING_STAGES.length,
    saveDraft: (
      db,
      project,
      stageIndex,
      body,
      expectedRevision,
      _expectedComponents,
      expectedGeneration,
    ) =>
      saveStageDraft(db, project, stageIndex, sanitizeDraft(body.draft ?? {}), {
        expectedRevision,
        expectedGeneration,
      }),
    judge: (db, project, stageIndex, body, { staff }) =>
      judgeImageCoding(db, project, stageIndex, body, { bypassLock: staff }),
  });
}
