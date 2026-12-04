import { hslToRgb, luminanceOf, planeCss, type PlaneColor, type PlanePoint } from "./plane.ts";

export const TO_PAPER = -1;

export const PAPER_CELL = 0;

export const PAPER: PlaneColor = {
  id: "paper",
  name: "纸白",
  hue: 0,
  lightness: 96,
  saturation: 4,
};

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

export function sourceColor(index: number): PlaneColor {
  return SOURCE_COLORS[index - 1] ?? PAPER;
}

export function tonerColor(index: number): PlaneColor {
  return TONER_RACK[index] ?? PAPER;
}

export function sourceCellCss(cell: number): string {
  return cell === PAPER_CELL ? planeCss(PAPER) : planeCss(sourceColor(cell));
}

export function tonerCellCss(cell: number): string {
  return cell === PAPER_CELL ? planeCss(PAPER) : planeCss(tonerColor(cell - 1));
}

export function cellLuminance(cell: number): number {
  return cell === PAPER_CELL
    ? luminanceOf(hslToRgb(PAPER))
    : luminanceOf(hslToRgb(sourceColor(cell)));
}

export function sourcePoint(index: number): PlanePoint {
  const color = sourceColor(index);
  return { lightness: color.lightness, saturation: color.saturation };
}

export function tonerPoint(index: number): PlanePoint {
  const color = tonerColor(index);
  return { lightness: color.lightness, saturation: color.saturation };
}
