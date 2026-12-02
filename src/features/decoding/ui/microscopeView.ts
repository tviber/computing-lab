import type { DecodingControls, LabPayload } from "../domain/protocol.ts";
import type { ByteDetail } from "./byteDetail.ts";
import type { DecodingFocus } from "./decodingFocus.ts";

export type MicroscopeViewProps = {
  payload: LabPayload;
  stageIndex: number;
  controls: DecodingControls;
  focus?: DecodingFocus;
  onInspect?: (detail: ByteDetail | null) => void;
  onFocus?: (focus: DecodingFocus) => void;
  onFillControl?: (patch: Partial<DecodingControls>) => void;
};

export const CHANNEL_INDEX = { r: 0, g: 1, b: 2 } as const;
export const STORED_CHANNEL_INDEX = { b: 0, g: 1, r: 2 } as const;

export function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}
