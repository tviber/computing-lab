/**
 * A small, UI-only selection model shared by the byte microscope and the
 * forensic instrument. Domain code never imports it.
 */

export type DecodingFocus =
  | Readonly<{
      kind: "range";
      start: number;
      end: number;
      label?: string;
      pixelIndex?: number;
      sampleIndex?: number;
    }>
  | Readonly<{
      kind: "pixel";
      pixelIndex: number;
      label?: string;
      start?: number;
      end?: number;
      sampleIndex?: number;
    }>
  | null;

export function rangeFocus(
  start: number,
  end: number,
  label?: string,
  extra?: { pixelIndex?: number; sampleIndex?: number },
): DecodingFocus {
  return {
    kind: "range",
    start: Math.max(0, start),
    end: Math.max(start + 1, end),
    label,
    ...extra,
  };
}

export function pixelFocus(
  pixelIndex: number,
  label?: string,
  byteRange?: { start: number; end: number },
): DecodingFocus {
  return {
    kind: "pixel",
    pixelIndex: Math.max(0, pixelIndex),
    label,
    ...(byteRange ? { start: byteRange.start, end: byteRange.end } : {}),
  };
}

export function focusContainsByte(focus: DecodingFocus, offset: number): boolean {
  if (!focus) return false;
  if (focus.kind === "range") return offset >= focus.start && offset < focus.end;
  return focus.start !== undefined && focus.end !== undefined
    ? offset >= focus.start && offset < focus.end
    : false;
}

export function focusContainsPixel(focus: DecodingFocus, pixelIndex: number): boolean {
  return focus?.kind === "pixel" && focus.pixelIndex === pixelIndex;
}
