/** Shared derivation for the live workbench and deterministic preview scenes. */
import { statusForStage, syncConflictForStage } from "../../../shared/lab/saveStatus.ts";
import { decodeBmp, pixelDiffCount } from "../domain/bmp.ts";
import { bitPlanePixels, decodeManual, normalizeControls } from "../domain/forensics.ts";
import { hiddenMessageOf } from "../domain/payload.ts";
import type { DecodingDraft, LabPayload } from "../domain/protocol.ts";
import { seedFor } from "../domain/rng.ts";
import { verifyArtifact } from "../domain/verify.ts";
import {
  DECODING_STAGES,
  decodingStageUnlocked,
  getDecodingStage,
  nextDecodingStage,
  starterCodeFor,
  type DecodingStageDef,
} from "../domain/stages.ts";
import { draftOf, stageOf, type DecodingLessonState } from "../lesson/state.ts";
import type {
  DecodingLabViewModel,
  DecodingRunResult,
  DecodingStageItem,
  RepairDiagnostic,
} from "./viewModel.ts";

export function createDecodingViewModel(input: {
  state: DecodingLessonState;
  userId: string;
  running: boolean;
  lastRun: DecodingRunResult | null;
  runError: string | null;
  submitting: boolean;
  loadError: string | null;
  submitError: string | null;
}): DecodingLabViewModel {
  const { state } = input;
  const stage = stageOf(state);
  const draft = draftOf(state);
  const payload = state.payloads[state.stageIndex];
  const controls = normalizeControls(draft.controls, state.stageIndex);
  const manual = stage && stage.index <= 3 && payload ? decodeManual(payload, controls) : null;
  const lastRun = manual ?? input.lastRun;
  const targetPixels = payload?.kind === "bmp" ? decodeBmp(payload.bytes) : null;
  const pixelDiff =
    lastRun && "pixels" in lastRun && targetPixels
      ? pixelDiffCount(lastRun.pixels, targetPixels)
      : null;
  const hasEditor =
    stage?.kind === "repair" || (stage?.kind === "bmp-script" && controls.extraction);
  const stageItem = (s: (typeof DECODING_STAGES)[number]): DecodingStageItem => ({
    id: s.id,
    index: s.index,
    title: s.title,
    englishTitle: s.englishTitle,
    active: s.index === state.stageIndex,
    passed: state.passedStages.includes(s.index),
    unlocked: state.freeNavigation || decodingStageUnlocked(state.passedStages, s.index),
  });
  const next = nextDecodingStage(state.passedStages);
  const hiddenPayload = state.payloads[5];
  const stdout =
    lastRun && "stdout" in lastRun && typeof lastRun.stdout === "string" ? lastRun.stdout : null;
  return {
    stage: stage ?? null,
    stagePassed: stage ? state.passedStages.includes(stage.index) : false,
    finalMessage:
      state.passedStages.includes(5) && hiddenPayload?.kind === "bmp"
        ? hiddenMessageOf(hiddenPayload.bytes)
        : null,
    controls,
    evidence: DECODING_STAGES.map((s) => ({
      stageIndex: s.index,
      title: s.title,
      takeaway: s.takeaway,
      passed: state.passedStages.includes(s.index),
    })),
    rail: {
      corePassed: DECODING_STAGES.filter((s) => state.passedStages.includes(s.index)).length,
      coreTotal: DECODING_STAGES.length,
      core: DECODING_STAGES.map((s) => ({ stage: stageItem(s), challenges: [] })),
      challenges: [],
    },
    feedback: {
      saveStatus: statusForStage(state.saveStatusByStage, state.stageIndex),
      unresolvedSyncConflict: syncConflictForStage(state.unresolvedSyncConflicts, state.stageIndex),
      conflictLocalAvailable: state.conflictedLocalDrafts[state.stageIndex] !== undefined,
      message: state.message,
      error: input.loadError ?? input.submitError,
    },
    payload: payload ?? null,
    verdicts: draft.verdicts,
    editor:
      hasEditor && stage && payload
        ? {
            source:
              draft.code.trim() ||
              starterCodeFor(stage, seedFor(input.userId, "decoding", stage.index)),
            running: input.running,
          }
        : null,
    output:
      stage && payload
        ? {
            runError: input.runError,
            lastRun,
            stdout,
            repairDiagnostics: repairDiagnosticsFor(stage, payload, lastRun),
            planePixels:
              stage?.kind === "bmp-script" && payload?.kind === "bmp"
                ? bitPlanePixels(payload.bytes, controls.bitPlane, controls.channel)
                : null,
            targetPixels,
            pixelDiff,
          }
        : null,
    submission: {
      submitting: input.submitting,
      blocker: submitBlocker(stage, payload, draft, lastRun),
    },
    judge: state.judgeOutcome
      ? {
          outcome: state.judgeOutcome,
          nextStageIndex: getDecodingStage(next) ? next : null,
        }
      : null,
  };
}

function repairDiagnosticsFor(
  stage: DecodingStageDef | undefined,
  payload: LabPayload | undefined,
  lastRun: DecodingRunResult | null,
): RepairDiagnostic[] {
  if (
    stage?.kind !== "repair" ||
    payload?.kind !== "repair" ||
    !lastRun ||
    !("images" in lastRun)
  ) {
    return [];
  }
  const expected = payload.samples.map((sample) => decodeBmp(sample.bytes));
  const parts = verifyArtifact(stage, { images: lastRun.images }, { images: expected });
  const faultName: Record<string, string> = {
    offset: "像素起点",
    channels: "颜色通道",
    height: "行序",
  };
  return payload.samples.map((sample, index) => ({
    index,
    label: `${index + 1} 号猫（${faultName[sample.id] ?? "文件头"}）`,
    header: `width = ${sample.width}, height = ${
      sample.height > 0 ? `+${sample.height}` : sample.height
    }, offset = ${sample.offset}`,
    ok: parts[index]?.ok ?? false,
    detail: parts[index]?.detail ?? "无法比对这张猫图。",
  }));
}

function submitBlocker(
  stage: DecodingStageDef | undefined,
  payload: LabPayload | undefined,
  draft: DecodingDraft,
  lastRun: DecodingRunResult | null,
): string | null {
  if (!stage || !payload) return "证据盘还在读取，稍等一下。";
  switch (payload.kind) {
    case "files":
      return payload.files.every((_, index) => Boolean(draft.verdicts[index]))
        ? null
        : "给三个文件各点选一种读法芯片，再提交本关。";
    case "repair":
      return lastRun && "images" in lastRun && lastRun.images.length === payload.samples.length
        ? null
        : "运行解码，让三张猫图一起接受检查。";
    case "bmp":
      if (stage.kind === "bmp-script") {
        if (lastRun && "text" in lastRun && lastRun.text.length > 0) return null;
        return "先看见隐藏密文，再点选代码插槽提取完整线索。";
      }
      if (
        lastRun &&
        "pixels" in lastRun &&
        pixelDiffCount(lastRun.pixels, decodeBmp(payload.bytes)) === 0
      )
        return null;
      return "让 Width、Offset、通道和行序全部对齐，猫才会清晰出现。";
    default:
      return lastRun && "text" in lastRun && lastRun.text.length > 0
        ? null
        : "拨动规则，让字节流变成文字。";
  }
}
