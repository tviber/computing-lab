/**
 * Palette data for the image-coding lab.
 *
 * One badge is a 16×16 grid of palette indices: 0 is paper, 1..8 are the eight
 * "据点" source inks (SOURCE_COLORS), and every source ink is printed with one
 * of eight toner cartridges (TONER_RACK) or left as paper. Paper is always
 * available for free and therefore behaves like a ninth toner.
 *
 * Coordinates live on the (lightness, saturation) plane from `plane.ts`. The
 * numbers are data, not logic: `scripts/calibrate-image-coding.ts` prints the
 * scan behind them and `domain/solvability.ts` asserts the stages stay solvable.
 */

import {
  hslToRgb,
  luminanceOf,
  planeCss,
  type PlaneColor,
  type PlanePoint,
  type RGB,
} from "./plane.ts";

/** Cell value meaning "leave it as paper" in a mapping table. */
export const TO_PAPER = -1;
/** Paper's cell value inside a badge. */
export const PAPER_CELL = 0;

/** Paper white — the free ninth "toner". */
export const PAPER: PlaneColor = {
  id: "paper",
  name: "纸白",
  hue: 0,
  lightness: 96,
  saturation: 4,
};

/**
 * The eight source inks (badge cells 1..8). `indigo` and `rosewood` are the
 * magenta-trap carriers: both sit at the same lightness, one hue apart, so a
 * loaded magenta cartridge claims them both.
 */
export const SOURCE_COLORS: readonly PlaneColor[] = [
  { id: "xuan", name: "玄墨", hue: 220, lightness: 18, saturation: 14 },
  { id: "indigo", name: "靛青", hue: 232, lightness: 36, saturation: 62 },
  { id: "bamboo", name: "竹青", hue: 152, lightness: 50, saturation: 52 },
  { id: "moss", name: "苔绿", hue: 118, lightness: 30, saturation: 40 },
  { id: "rattan", name: "藤黄", hue: 48, lightness: 80, saturation: 86 },
  { id: "cinnabar", name: "朱砂", hue: 8, lightness: 54, saturation: 76 },
  { id: "rosewood", name: "紫檀", hue: 340, lightness: 48, saturation: 68 },
  { id: "ivory", name: "素白", hue: 45, lightness: 92, saturation: 14 },
];

/** The eight toner cartridges the printer can hold. */
export const TONER_RACK: readonly PlaneColor[] = [
  { id: "black", name: "黑", hue: 220, lightness: 14, saturation: 8 },
  { id: "blue", name: "靛蓝", hue: 228, lightness: 36, saturation: 58 },
  { id: "cyan", name: "青", hue: 176, lightness: 52, saturation: 50 },
  { id: "green", name: "绿", hue: 130, lightness: 28, saturation: 38 },
  { id: "yellow", name: "黄", hue: 50, lightness: 82, saturation: 88 },
  { id: "orange", name: "橙", hue: 28, lightness: 62, saturation: 80 },
  { id: "red", name: "红", hue: 4, lightness: 36, saturation: 74 },
  { id: "magenta", name: "洋红", hue: 330, lightness: 36, saturation: 64 },
];

export const SOURCE_COLOR_COUNT = SOURCE_COLORS.length;
export const TONER_COUNT = TONER_RACK.length;

/** Source colour index (1..8) → its plane description. */
export function sourceColor(index: number): PlaneColor {
  return SOURCE_COLORS[index - 1] ?? PAPER;
}

/** Toner index (0..7) → its plane description. */
export function tonerColor(index: number): PlaneColor {
  return TONER_RACK[index] ?? PAPER;
}

export function sourceRgb(index: number): RGB {
  return index === PAPER_CELL ? hslToRgb(PAPER) : hslToRgb(sourceColor(index));
}

/** Display colour for a badge cell: 0 = paper, i = SOURCE_COLORS[i-1]. */
export function sourceCellCss(cell: number): string {
  return cell === PAPER_CELL ? planeCss(PAPER) : planeCss(sourceColor(cell));
}

/** Display colour for a printed cell: 0 = paper, i+1 = TONER_RACK[i]. */
export function tonerCellCss(cell: number): string {
  return cell === PAPER_CELL ? planeCss(PAPER) : planeCss(tonerColor(cell - 1));
}

/** Per-cell brightness for badge cells: 0..255. */
export function cellLuminance(cell: number): number {
  return cell === PAPER_CELL
    ? luminanceOf(hslToRgb(PAPER))
    : luminanceOf(hslToRgb(sourceColor(cell)));
}

/** Plane position of a source colour index (1..8). */
export function sourcePoint(index: number): PlanePoint {
  const color = sourceColor(index);
  return { lightness: color.lightness, saturation: color.saturation };
}

/** Plane position of a toner index (0..7). */
export function tonerPoint(index: number): PlanePoint {
  const color = tonerColor(index);
  return { lightness: color.lightness, saturation: color.saturation };
}
