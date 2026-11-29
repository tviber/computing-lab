/**
 * Student-facing error translation for the lunch-shift Pyodide runs:
 * raw Python/worker messages mapped to the check that fixes them, plus a
 * pre-run scan for full-width punctuation in real code (string literals
 * and comments are skipped — Chinese words inside string literals are
 * legal).
 */

export function friendlyRunError(raw: string): string {
  const syntax = /SyntaxError:.*line (\d+)/.exec(raw);
  if (syntax) return `第 ${syntax[1]} 行附近写错了。检查这一行的括号、引号和冒号。（${raw}）`;
  const name = /NameError: name '(\w+)' is not defined/.exec(raw);
  if (name) return `${name[1]} 还没定义。检查拼写，或者是不是先用后定义了。（${raw}）`;
  if (/IndentationError/.test(raw)) return `缩进不对。同一层代码前面的空格要一样。（${raw}）`;
  if (/TypeError/.test(raw))
    return `这一行拿错了值的类型。检查是不是把文字当成数字用了。（${raw}）`;
  return raw;
}

const FULL_WIDTH = new Set(["“", "”", "‘", "’", "：", "，"]);

export type PunctuationHit = { line: number; ch: string };

/**
 * Find full-width punctuation outside string literals and comments. A tiny
 * lexer is enough: track quote state (including triple quotes), backslash
 * escapes and `#` comments; everything else is real code.
 */
export function findFullWidthPunctuation(code: string): PunctuationHit[] {
  const hits: PunctuationHit[] = [];
  let line = 1;
  let i = 0;
  const n = code.length;
  const quoteAt = (offset: number): string | null => {
    if (code.startsWith('"""', offset)) return '"""';
    if (code.startsWith("'''", offset)) return "'''";
    const ch = code[offset];
    return ch === '"' || ch === "'" ? ch : null;
  };
  while (i < n) {
    const ch = code[i];
    if (ch === "\n") {
      line++;
      i++;
      continue;
    }
    if (ch === "#") {
      while (i < n && code[i] !== "\n") i++;
      continue;
    }
    const quote = quoteAt(i);
    if (quote) {
      i += quote.length;
      while (i < n) {
        if (code[i] === "\\") {
          i += 2;
          continue;
        }
        if (code.startsWith(quote, i)) {
          i += quote.length;
          break;
        }
        if (code[i] === "\n") {
          line++;
          i++;
          if (quote.length === 1) break; // unterminated single-quoted string
          continue;
        }
        i++;
      }
      continue;
    }
    if (FULL_WIDTH.has(ch)) hits.push({ line, ch });
    i++;
  }
  return hits;
}

/** One student-readable sentence for the punctuation hits, or null. */
export function describeFullWidthPunctuation(code: string): string | null {
  const hits = findFullWidthPunctuation(code);
  if (hits.length === 0) return null;
  const first = hits[0];
  return `第 ${first.line} 行有中文标点「${first.ch}」。代码里的括号、引号、逗号要换成英文半角；字符串里写中文没问题。`;
}
