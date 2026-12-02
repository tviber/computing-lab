import { seedFor } from "../domain/rng.ts";
import { generatePayload } from "../domain/payload.ts";
import { defaultControls } from "../domain/forensics.ts";
import { DECODING_STAGES, getDecodingStage } from "../domain/stages.ts";
import { createDecodingLessonState } from "../lesson/state.ts";
import { createDecodingViewModel } from "../controller/createViewModel.ts";
import type {
  DecodingLabActions,
  DecodingLabViewModel,
  DecodingRunResult,
} from "../controller/viewModel.ts";
import type { DecodingJudgeResult } from "../domain/protocol.ts";

const PREVIEW_USER = "preview-student";

/** Public, synthetic data only. Never import server judge or real projects. */
function fixture(
  options: {
    stage?: number;
    verdicts?: DecodingLabViewModel["verdicts"];
    running?: boolean;
    lastRun?: DecodingRunResult;
    runError?: string;
    controls?: Partial<DecodingLabViewModel["controls"]>;
    saveStatus?: "saving" | "error";
    loadError?: string;
    judgeFailed?: boolean;
  } = {},
): DecodingLabViewModel {
  const state = createDecodingLessonState(options.stage ?? 1);
  state.passedStages = Array.from({ length: state.stageIndex - 1 }, (_, i) => i + 1);
  state.saveStatusByStage = options.saveStatus ? { [state.stageIndex]: options.saveStatus } : {};
  const stage = getDecodingStage(state.stageIndex)!;
  // Deterministic payloads straight from the domain generator — same path
  // the server uses, so previews show real stage data.
  state.payloads = Object.fromEntries(
    DECODING_STAGES.map((entry) => [
      entry.index,
      generatePayload(entry, seedFor(PREVIEW_USER, "decoding", entry.index)).payload,
    ]),
  );
  state.drafts = {
    [stage.index]: {
      code: "",
      fills: {},
      conceptAnswers: {},
      verdicts: options.verdicts ?? [],
      ...(options.controls
        ? { controls: { ...defaultControls(state.stageIndex), ...options.controls } }
        : {}),
    },
  };
  if (options.judgeFailed) {
    const outcome: DecodingJudgeResult = {
      passed: false,
      submissionId: "preview-synthetic",
      currentStage: stage.index,
      passedStages: state.passedStages,
      parts: [{ id: "artifact", label: "解码产物比对", ok: false, detail: "第 1 个字符不符" }],
    };
    state.judgeOutcome = outcome;
  }
  return createDecodingViewModel({
    state,
    userId: PREVIEW_USER,
    running: options.running ?? false,
    lastRun: options.lastRun ?? null,
    runError: options.runError ?? null,
    submitting: false,
    loadError: options.loadError ?? null,
    submitError: null,
  });
}

export const decodingPreviewFixtures = [
  { id: "initial", label: "字符编码 · 待调整", model: fixture() },
  { id: "decoded", label: "字符编码 · 已还原", model: fixture({ controls: { shift: 0 } }) },
  { id: "bits-stage", label: "二进制密文", model: fixture({ stage: 2 }) },
  { id: "bmp-stage", label: "BMP 乱码猫", model: fixture({ stage: 3, controls: { width: 7 } }) },
  { id: "files-stage", label: "档案室 · 三个文件", model: fixture({ stage: 4 }) },
  {
    id: "plane-stage",
    label: "位平面 X 光",
    model: fixture({ stage: 5, controls: { bitPlane: 0 } }),
  },
  { id: "repair-stage", label: "故障猫修复", model: fixture({ stage: 6 }) },
  { id: "judge-failed", label: "判题失败", model: fixture({ judgeFailed: true }) },
  { id: "saving", label: "正在保存", model: fixture({ saveStatus: "saving" }) },
  { id: "save-error", label: "保存异常", model: fixture({ saveStatus: "error" }) },
  {
    id: "load-error",
    label: "加载异常",
    model: fixture({ loadError: "预览：草稿加载失败，请稍后重试。" }),
  },
] as const;

/** Fixed scenes record intents; they never start workers, fetch or save a draft. */
export function createDecodingPreviewActions(record: (action: string) => void): DecodingLabActions {
  return {
    selectStage: (index) => record(`selectStage(${index})`),
    dismissMessage: () => record("dismissMessage"),
    setCode: (code) => record(`setCode(${code})`),
    setControls: (patch) => record(`setControls(${JSON.stringify(patch)})`),
    run: () => record("run"),
    setVerdict: (index) => record(`setVerdict(${index})`),
    submit: async () => record("submit"),
    restoreConflictLocal: () => record("restoreConflictLocal"),
    discardConflictLocal: () => record("discardConflictLocal"),
    retrySyncConflict: () => record("retrySyncConflict"),
  };
}
