/** Data-only artifacts are checked against a server-rebuilt E-01 evidence disk. */
import type { LabProjectPayload } from "../../../shared/lab/contracts.ts";
import type { PixelMatrix } from "./bmp.ts";

export type DecoderChoice = "text" | "image" | "audio";
export type DecodingControls = {
  table: "ascii" | "shifted";
  shift: number;
  groupSize: 5 | 6 | 7 | 8;
  bitOrder: "msb" | "lsb";
  bitOffset: number;
  width: number;
  offset: number;
  channels: "rgb" | "bgr";
  bottomUp: boolean;
  bitPlane: number;
  channel: "r" | "g" | "b";
  extraction: boolean;
};
export type FileVerdict = {
  decoder: DecoderChoice;
  text?: string;
  pixels?: PixelMatrix;
  /** Deterministic sample fingerprint; raw audio is never submitted. */
  fingerprint?: number[];
};
export type LabFile = { id: string; meta: string; bytes: number[] };
export type RepairSampleId = "offset" | "channels" | "height";
export type LabPayload =
  | { kind: "codes"; codes: number[] }
  | { kind: "bits"; groups: string[] }
  | { kind: "bmp"; bytes: number[]; width: number; height: number }
  | { kind: "files"; files: LabFile[] }
  | {
      kind: "repair";
      samples: {
        id: RepairSampleId;
        bytes: number[];
        width: number;
        height: number;
        offset: number;
      }[];
    };

export type DecodingDraft = {
  code: string;
  /** Legacy drafts can retain these fields, but neither affects passing. */
  fills: Record<string, string>;
  conceptAnswers: Record<string, number>;
  verdicts: (FileVerdict | null)[];
  controls?: DecodingControls;
};
export type DecodingSubmission = {
  stageIndex: number;
  artifact: unknown;
  code?: string;
  controls?: DecodingControls;
  conceptAnswers?: Record<string, number>;
};
export type PartVerdict = { id: string; label: string; ok: boolean; detail: string | null };
export type DecodingJudgeResult = {
  passed: boolean;
  parts: PartVerdict[];
  submissionId: string;
  currentStage: number;
  passedStages: number[];
};
export type DecodingProjectPayload = LabProjectPayload<DecodingDraft> & {
  payloads: Record<number, LabPayload>;
};
