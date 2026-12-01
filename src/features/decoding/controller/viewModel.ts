import type { LabResetControlsProps } from "../../../shared/lab/LabPageShell";
import type { PixelMatrix } from "../domain/bmp.ts";
import type {
  DecoderChoice,
  DecodingControls,
  DecodingDraft,
  DecodingJudgeResult,
  FileVerdict as DecodedFileVerdict,
  LabPayload,
} from "../domain/protocol.ts";
import type { DecodingStageDef } from "../domain/stages.ts";
import type { SaveStatus } from "../lesson/state.ts";

export type DecodingRunResult =
  | { text: string; stdout?: string }
  | { pixels: PixelMatrix; stdout?: string }
  | { images: PixelMatrix[]; stdout?: string };

export type RepairDiagnostic = Readonly<{
  index: number;
  label: string;
  header: string;
  ok: boolean;
  detail: string | null;
}>;

export type DecodingStageItem = Readonly<{
  id: string;
  index: number;
  title: string;
  englishTitle: string;
  active: boolean;
  passed: boolean;
  unlocked: boolean;
}>;

export type FileVerdict = DecodedFileVerdict | null;

export type DecodingLabViewModel = Readonly<{
  stage: DecodingStageDef | null;
  stagePassed: boolean;
  finalMessage: string | null;
  controls: DecodingControls;
  evidence: readonly Readonly<{
    stageIndex: number;
    title: string;
    takeaway: string;
    passed: boolean;
  }>[];
  rail: Readonly<{
    corePassed: number;
    coreTotal: number;
    core: readonly Readonly<{
      stage: DecodingStageItem;
      challenges: readonly DecodingStageItem[];
    }>[];
    challenges: readonly DecodingStageItem[];
  }>;
  feedback: Readonly<{
    saveStatus: SaveStatus;
    unresolvedSyncConflict: boolean;
    conflictLocalAvailable: boolean;
    message: string | null;
    error: string | null;
  }>;
  payload: LabPayload | null;
  verdicts: DecodingDraft["verdicts"];
  editor: Readonly<{
    source: string;
    running: boolean;
  }> | null;
  output: Readonly<{
    runError: string | null;
    lastRun: DecodingRunResult | null;
    stdout: string | null;
    repairDiagnostics: readonly RepairDiagnostic[];
    planePixels: PixelMatrix | null;
    targetPixels: PixelMatrix | null;
    pixelDiff: number | null;
  }> | null;
  submission: Readonly<{
    submitting: boolean;
    blocker: string | null;
  }>;
  judge: Readonly<{
    outcome: DecodingJudgeResult;
    nextStageIndex: number | null;
  }> | null;
}>;

export type DecodingLabActions = {
  selectStage(index: number): void;
  dismissMessage(): void;
  setCode(code: string): void;
  setControls(patch: Partial<DecodingControls>): void;
  run(): void;
  setVerdict(fileIndex: number, verdict: FileVerdict, expectDecoder?: DecoderChoice): void;
  submit(): Promise<void>;
  restoreConflictLocal(): void;
  discardConflictLocal(): void;
  retrySyncConflict(): void;
};

export type DecodingWorkspaceProps = {
  model: DecodingLabViewModel;
  actions: DecodingLabActions;
  /** Submissions already made on the current stage. */
  attempts?: number;
  /** Records a hint open so the teacher dashboard can count help-seeking. */
  onHintOpen?: (level: number) => void;
};

/** What the controller hands the page: the workspace props plus the shared
 *  reset controls, which the page passes straight to `LabPageShell`. */
export type DecodingLabController = DecodingWorkspaceProps & {
  resetControls: LabResetControlsProps;
};
