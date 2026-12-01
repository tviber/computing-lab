/**
 * The palette plane: every colour in this lab lives at (lightness, saturation)
 * and is compared by squared plane distance.
 *
 * Hue is stored for display only and is deliberately ignored by the distance.
 * That is the whole lesson of stages 3 and 4: a toner can be "close" to two
 * inks that differ only in hue, so loading it folds two real colours into one
 * territory. A single integer rule (nearest loaded toner on the plane) decides
 * every print, in the browser and in the judge.
 */

export type PlaneColor = {
  /** Stable identifier used in reports and CSS hooks. */
  id: string;
  /** Chinese display name. */
  name: string;
  /** 0..359 — display only, never part of the distance. */
  hue: number;
  /** 0..100 — the plane's x axis. */
  lightness: number;
  /** 0..100 — the plane's y axis. */
  saturation: number;
};

export type PlanePoint = { lightness: number; saturation: number };

export type RGB = [number, number, number];

/** Squared plane distance — integer math, identical everywhere. */
export function planeDist2(a: PlanePoint, b: PlanePoint): number {
  const dl = a.lightness - b.lightness;
  const ds = a.saturation - b.saturation;
  return dl * dl + ds * ds;
}

const clampByte = (value: number): number => Math.max(0, Math.min(255, Math.round(value)));

/** Integer HSL→RGB. `saturation`/`lightness` are 0..100, `hue` 0..359. */
export function hslToRgb(color: PlaneColor): RGB {
  const h = (((color.hue % 360) + 360) % 360) / 60;
  const saturation = Math.max(0, Math.min(100, color.saturation)) / 100;
  const lightness = Math.max(0, Math.min(100, color.lightness)) / 100;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const second = chroma * (1 - Math.abs((h % 2) - 1));
  const offset = lightness - chroma / 2;
  let rgb: [number, number, number];
  if (h < 1) rgb = [chroma, second, 0];
  else if (h < 2) rgb = [second, chroma, 0];
  else if (h < 3) rgb = [0, chroma, second];
  else if (h < 4) rgb = [0, second, chroma];
  else if (h < 5) rgb = [second, 0, chroma];
  else rgb = [chroma, 0, second];
  return [
    clampByte((rgb[0] + offset) * 255),
    clampByte((rgb[1] + offset) * 255),
    clampByte((rgb[2] + offset) * 255),
  ];
}

export function rgbCss(rgb: RGB): string {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

export function planeCss(color: PlaneColor): string {
  return rgbCss(hslToRgb(color));
}

/** Integer perceived brightness (0..255) used by the bit-budget signal. */
export function luminanceOf(rgb: RGB): number {
  return Math.floor((299 * rgb[0] + 587 * rgb[1] + 114 * rgb[2]) / 1000);
}

/** Clamps an arbitrary point onto the 0..100 plane. */
export function clampPlanePoint(point: PlanePoint): PlanePoint {
  const clamp = (value: number) =>
    Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 0;
  return { lightness: clamp(point.lightness), saturation: clamp(point.saturation) };
}

/** Plane point → percentage pair for CSS positioning inside the territory map. */
export function planeCssPosition(point: PlanePoint): { left: string; top: string } {
  const { lightness, saturation } = clampPlanePoint(point);
  return { left: `${lightness}%`, top: `${saturation}%` };
}
