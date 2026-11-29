/**
 * Submission artifact checks — pure functions shared by the server judge and
 * the unit tests. Each check reports the first place the artifact diverges
 * from the reference decode without leaking the expected answer.
 */

import { encodeBmp, type PixelMatrix } from "./bmp.ts";
import { repairFaultPixels } from "./forensics.ts";
import type { FileVerdict, PartVerdict } from "./protocol.ts";
import type { DecodingStageDef } from "./stages.ts";

export type Expected =
  | { text: string }
  | { pixels: PixelMatrix }
  | { verdicts: FileVerdict[] }
  | { images: PixelMatrix[] };

// ---------- artifact sanitization (bounded, typed) ----------

export function sanitizeText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (text.length === 0 || text.length > 200) return null;
  return text;
}

export function sanitizePixels(raw: unknown): PixelMatrix | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 64) return null;
  const matrix: PixelMatrix = [];
  const width = Array.isArray(raw[0]) ? raw[0].length : 0;
  if (width === 0 || width > 64) return null;
  for (const row of raw) {
    if (!Array.isArray(row) || row.length !== width) return null;
    const outRow: [number, number, number][] = [];
    for (const px of row) {
      if (
        !Array.isArray(px) ||
        px.length !== 3 ||
        !px.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
      ) {
        return null;
      }
      outRow.push([px[0], px[1], px[2]]);
    }
    matrix.push(outRow);
  }
  return matrix;
}

export function sanitizeImages(raw: unknown): PixelMatrix[] | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  const images = raw.map(sanitizePixels);
  return images.every((image): image is PixelMatrix => image !== null) ? images : null;
}

export function sanitizeVerdicts(raw: unknown): FileVerdict[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 8) return null;
  const out: FileVerdict[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") return null;
    const { decoder, text, pixels, fingerprint } = entry as Record<string, unknown>;
    if (decoder !== "text" && decoder !== "image" && decoder !== "audio") return null;
    const item: FileVerdict = { decoder };
    if (text !== undefined) {
      const clean = sanitizeText(text);
      if (clean === null) return null;
      item.text = clean;
    }
    if (pixels !== undefined) {
      const clean = sanitizePixels(pixels);
      if (clean === null) return null;
      item.pixels = clean;
    }
    if (fingerprint !== undefined) {
      if (
        !Array.isArray(fingerprint) ||
        fingerprint.length !== 2 ||
        !fingerprint.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff)
      )
        return null;
      item.fingerprint = fingerprint;
    }
    out.push(item);
  }
  return out;
}

// ---------- comparisons ----------

function textDetail(actual: string, expected: string): string {
  if (actual.length !== expected.length) {
    return `长度不符：提交了 ${actual.length} 个字符，应有 ${expected.length} 个`;
  }
  for (let i = 0; i < expected.length; i += 1) {
    if (actual[i] !== expected[i]) return `第 ${i + 1} 个字符不符`;
  }
  return "";
}

function pixelsEqual(a: PixelMatrix, b: PixelMatrix): boolean {
  if (a.length !== b.length || a[0]?.length !== b[0]?.length) return false;
  return a.every((row, y) => row.every((px, x) => px.every((v, c) => v === b[y][x][c])));
}

/** R↔B channel swap — reading bytes as R,G,B instead of B,G,R. */
const swapChannels = (p: PixelMatrix): PixelMatrix =>
  p.map((row) => row.map(([r, g, b]) => [b, g, r] as (typeof row)[number]));
/** Bottom-up still stored as top-down — the missing pixels.reverse(). */
const flipRows = (p: PixelMatrix): PixelMatrix => [...p].reverse();
/** Row/column transpose — i = (x * height + y) instead of (y * width + x). */
const transpose = (p: PixelMatrix): PixelMatrix => p[0].map((_, x) => p.map((row) => row[x]));

/**
 * Name the common decoder bug that produced this matrix before falling back
 * to the first-mismatch position — "how it's wrong" beats "where it's wrong".
 */
function pixelsDetail(
  actual: PixelMatrix,
  expected: PixelMatrix,
  /** Storage convention worth naming when the image flips — top-down files
   * have no such convention to point at. */
  flipHint = "核对像素行的排列顺序",
): string {
  if (actual.length !== expected.length || actual[0]?.length !== expected[0]?.length) {
    return `尺寸不符：提交了 ${actual[0]?.length ?? 0}×${actual.length}，应是 ${expected[0]?.length ?? 0}×${expected.length}`;
  }
  if (pixelsEqual(actual, expected)) return "";
  if (pixelsEqual(flipRows(actual), expected)) {
    return `画面上下颠倒了。${flipHint}`;
  }
  if (pixelsEqual(swapChannels(actual), expected)) {
    return "形状对了但颜色反了，核对 B、G、R 的通道顺序";
  }
  if (pixelsEqual(transpose(actual), expected)) {
    return "行和列对调了，检查像素位置是 (y * width + x)";
  }
  for (let y = 0; y < expected.length; y += 1) {
    for (let x = 0; x < expected[y].length; x += 1) {
      const a = actual[y][x];
      const e = expected[y][x];
      if (a[0] !== e[0] || a[1] !== e[1] || a[2] !== e[2]) {
        return `第 ${y + 1} 行第 ${x + 1} 个像素不符`;
      }
    }
  }
  return "";
}

export function checkText(actual: string, expected: string, label = "解码出的文本"): PartVerdict {
  const detail = textDetail(actual, expected);
  return { id: "text", label, ok: detail === "", detail: detail || null };
}

export function checkPixels(
  actual: PixelMatrix,
  expected: PixelMatrix,
  flipHint?: string,
): PartVerdict {
  const detail = pixelsDetail(actual, expected, flipHint);
  return { id: "pixels", label: "像素矩阵", ok: detail === "", detail: detail || null };
}

/** Classify the pixels that were actually returned, including combined mistakes. */
function repairPixelsDetail(actual: PixelMatrix, expected: PixelMatrix): string {
  if (pixelsEqual(actual, expected)) return "";
  const plainDetail = pixelsDetail(actual, expected);
  if (actual.length !== expected.length || actual[0]?.length !== expected[0]?.length) {
    return `${plainDetail}。从文件头分别读取宽度与有符号高度。`;
  }
  const rowHint = "猫倒挂了。检查有符号高度：负高度不翻转，正高度才翻转行。";
  const colorHint = "猫变蓝了。检查 BGR 到 RGB 的顺序。";
  const paddingHint = "行步长没算 padding，猫被切成了百叶窗。检查 stride 是否补齐到 4 字节。";
  // All combinations use the same storage rules as the real BMP samples.
  // This also recognizes partially repaired starters instead of assuming a
  // sample's original bug is still the reason its current output is wrong.
  const padded =
    (expected[0].length * 3) % 4 !== 0 ? repairFaultPixels(encodeBmp(expected), "padding") : null;
  for (let mask = 1; mask < 8; mask += 1) {
    if (mask & 4 && !padded) continue;
    let candidate = mask & 4 ? padded! : expected;
    if (mask & 2) candidate = swapChannels(candidate);
    if (mask & 1) candidate = flipRows(candidate);
    if (pixelsEqual(actual, candidate)) {
      return [mask & 4 ? paddingHint : "", mask & 2 ? colorHint : "", mask & 1 ? rowHint : ""]
        .filter(Boolean)
        .join(" ");
    }
  }
  return `${plainDetail}。先核对像素起点与行步长，再检查通道和行序。`;
}

/**
 * Verify a submission artifact against the reference answer generated with
 * the payload. Returns one verdict per checked part; a stage passes when
 * every part is ok.
 */
export function verifyArtifact(
  stage: DecodingStageDef,
  artifact: unknown,
  expected: Expected,
): PartVerdict[] {
  switch (stage.kind) {
    case "repair": {
      const images = sanitizeImages((artifact as { images?: unknown })?.images);
      const want = (expected as { images: PixelMatrix[] }).images;
      return want.map((pixels, i) => {
        const detail = images
          ? repairPixelsDetail(images[i], pixels)
          : "先运行解码，恢复三张猫图。";
        return {
          id: `repair-${i}`,
          label: ["行步长猫", "颜色猫", "行序猫"][i],
          ok: detail === "",
          detail: detail || null,
        };
      });
    }
    case "codes":
    case "bits":
    case "bmp-script": {
      const text = sanitizeText((artifact as { text?: unknown })?.text);
      if (text === null)
        return [{ id: "text", label: "解码出的文本", ok: false, detail: "格式不符" }];
      return [checkText(text, (expected as { text: string }).text)];
    }
    case "bmp": {
      const parts: PartVerdict[] = [];
      const exp = expected as { pixels: PixelMatrix };
      const pixels = sanitizePixels((artifact as { pixels?: unknown })?.pixels);
      if (pixels === null) {
        parts.push({ id: "pixels", label: "像素矩阵", ok: false, detail: "格式不符" });
      } else {
        parts.push(
          checkPixels(pixels, exp.pixels, "核对行序约定（BMP 里图像最下面一行存在最前面）"),
        );
      }
      return parts;
    }
    case "files": {
      const submitted = sanitizeVerdicts((artifact as { verdicts?: unknown })?.verdicts);
      const exp = (expected as { verdicts: FileVerdict[] }).verdicts;
      if (submitted === null || submitted.length !== exp.length) {
        return exp.map((_, i) => ({
          id: `file-${i}`,
          label: `文件 ${i + 1}`,
          ok: false,
          detail: "判定不完整",
        }));
      }
      return exp.flatMap((want, i) => {
        const got = submitted[i];
        const parts: PartVerdict[] = [
          {
            id: `file-${i}-decoder`,
            label: `文件 ${i + 1} 的解释方式`,
            ok: got.decoder === want.decoder,
            detail: got.decoder === want.decoder ? null : "解码方式与这份文件说的内容不符",
          },
        ];
        if (got.decoder === want.decoder) {
          if (want.decoder === "text") {
            const text = got.text ?? "";
            const detail = want.text !== undefined ? textDetail(text, want.text) : "缺少文本结果";
            parts.push({
              id: `file-${i}-text`,
              label: `文件 ${i + 1} 的文本结果`,
              ok: detail === "",
              detail: detail || null,
            });
          } else if (want.decoder === "image") {
            const detail =
              got.pixels !== undefined && want.pixels !== undefined
                ? pixelsDetail(got.pixels, want.pixels)
                : "缺少像素结果";
            parts.push({
              id: `file-${i}-pixels`,
              label: `文件 ${i + 1} 的像素结果`,
              ok: detail === "",
              detail: detail || null,
            });
          } else {
            const ok =
              got.fingerprint !== undefined &&
              got.fingerprint.length === want.fingerprint?.length &&
              got.fingerprint.every((n, j) => n === want.fingerprint?.[j]);
            parts.push({
              id: `file-${i}-audio`,
              label: `文件 ${i + 1} 的采样指纹`,
              ok,
              detail: ok ? null : "声音线索不完整，重新采用音频读法。",
            });
          }
        }
        return parts;
      });
    }
  }
}
