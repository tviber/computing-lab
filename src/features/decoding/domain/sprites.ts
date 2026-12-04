import type { Pixel, PixelMatrix } from "./bmp.ts";

export const SPRITE_SIZE = 8;

type Palette = { bg: Pixel; ink: Pixel };

const CAT_GLYPH: readonly string[] = [
  "..#..#..",
  ".##..##.",
  ".######.",
  ".#.##.#.",
  ".######.",
  "..####..",
  "##.####.",
  "...#....",
];

export const CAT_PALETTES: readonly Palette[] = [
  { bg: [255, 247, 237], ink: [234, 88, 12] },
  { bg: [248, 250, 252], ink: [37, 99, 235] },
  { bg: [240, 253, 244], ink: [22, 163, 74] },
  { bg: [250, 245, 255], ink: [147, 51, 234] },
  { bg: [255, 241, 242], ink: [225, 29, 72] },
];

export function catPixels(palette: Palette = CAT_PALETTES[0]): PixelMatrix {
  return CAT_GLYPH.map((row) =>
    [...row].map((ch) => [...(ch === "#" ? palette.ink : palette.bg)] as Pixel),
  );
}
