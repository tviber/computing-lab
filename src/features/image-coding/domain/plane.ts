export type PlaneColor = {

  id: string;

  name: string;

  hue: number;

  lightness: number;

  saturation: number;
};

export type PlanePoint = { lightness: number; saturation: number };

export type RGB = [number, number, number];

export function planeDist2(a: PlanePoint, b: PlanePoint): number {
  const dl = a.lightness - b.lightness;
  const ds = a.saturation - b.saturation;
  return dl * dl + ds * ds;
}

const clampByte = (value: number): number => Math.max(0, Math.min(255, Math.round(value)));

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

function rgbCss(rgb: RGB): string {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

export function planeCss(color: PlaneColor): string {
  return rgbCss(hslToRgb(color));
}

export function luminanceOf(rgb: RGB): number {
  return Math.floor((299 * rgb[0] + 587 * rgb[1] + 114 * rgb[2]) / 1000);
}
