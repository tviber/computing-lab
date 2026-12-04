const BLANK_RE = /__\((\d+)\)__/g;

export type ClozePart = { kind: "text"; text: string } | { kind: "blank"; id: string };

export function parseCloze(code: string): ClozePart[] {
  const parts: ClozePart[] = [];
  let last = 0;
  for (const match of code.matchAll(BLANK_RE)) {
    const index = match.index;
    if (index > last) parts.push({ kind: "text", text: code.slice(last, index) });
    parts.push({ kind: "blank", id: match[1] });
    last = index + match[0].length;
  }
  if (last < code.length) parts.push({ kind: "text", text: code.slice(last) });
  return parts;
}

export function hasCloze(code: string): boolean {

  return /__\(\d+\)__/.test(code);
}

export function assembleCloze(code: string, fills: Record<string, string>): string {
  return code.replace(BLANK_RE, (_, id: string) => {
    const fill = fills[id]?.trim();
    return fill ? fill : "?";
  });
}

export function clozeComplete(code: string, fills: Record<string, string>): boolean {
  return parseCloze(code)
    .filter((p) => p.kind === "blank")
    .every((p) => (fills[p.id] ?? "").trim().length > 0);
}
