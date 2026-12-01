/**
 * URL scenario codec: `?stage=1&n=8` or `?stage=5&w=8&h=8&bits=3` reproduces a
 * chosen experiment so a teacher can link to it. Everything is clamped at the
 * domain boundary; malformed parameters are ignored instead of throwing.
 */

import { clampSide } from "../domain/downsample.ts";
import { TO_PAPER } from "../domain/palette.ts";
import { sanitizeBits, sanitizeSubset, sanitizeTable } from "../domain/quantize.ts";
import { getCodingStage } from "../domain/stages.ts";
import type { ImageCodingLessonAction, ImageCodingLessonState } from "./state.ts";
import { draftOf, isStageUnlocked } from "./state.ts";

export type CodingScenario = {
  stageIndex: number | null;
  n: number | null;
  width: number | null;
  height: number | null;
  bits: 1 | 2 | 3 | null;
  toners: number[] | null;
  table: number[] | null;
};

function parseNumberList(raw: unknown): number[] | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const parts = raw.split(",").map((part) => Number(part.trim()));
  return parts.every((value) => Number.isFinite(value)) ? parts : null;
}

export function parseCodingScenario(search: Record<string, unknown>): CodingScenario {
  const integer = (value: unknown): number | null => {
    // `Number("")` and `Number(null)` are both 0; treat blank as "absent"
    // instead of clamping it up to MIN_SIDE.
    if (value === null || (typeof value === "string" && value.trim() === "")) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  };
  const stageIndex = integer(search.stage);
  const toners = sanitizeSubset(parseNumberList(search.toners) ?? []);
  const tableRaw = parseNumberList(search.table);
  const table =
    tableRaw && tableRaw.length === 8 && tableRaw.every((value) => Number.isInteger(value))
      ? sanitizeTable(tableRaw)
      : null;
  return {
    stageIndex: stageIndex !== null && getCodingStage(stageIndex) ? stageIndex : null,
    n: clampSide(integer(search.n)),
    width: clampSide(integer(search.w)),
    height: clampSide(integer(search.h)),
    bits: sanitizeBits(integer(search.bits)),
    toners: toners && toners.length ? toners : null,
    table,
  };
}

export function encodeCodingScenario(scenario: CodingScenario): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (scenario.stageIndex !== null) out.stage = scenario.stageIndex;
  if (scenario.n !== null) out.n = scenario.n;
  if (scenario.width !== null) out.w = scenario.width;
  if (scenario.height !== null) out.h = scenario.height;
  if (scenario.bits !== null) out.bits = scenario.bits;
  if (scenario.toners && scenario.toners.length) out.toners = scenario.toners.join(",");
  if (scenario.table) out.table = scenario.table.join(",");
  return out;
}

/**
 * Scenario → actions. A stage that is not unlocked drops the whole scenario, so
 * an old teacher link can never hand a student a locked stage.
 */
export function codingScenarioActions(
  state: ImageCodingLessonState,
  scenario: CodingScenario,
): ImageCodingLessonAction[] {
  if (scenario.stageIndex !== null && !isStageUnlocked(state, scenario.stageIndex)) return [];
  const actions: ImageCodingLessonAction[] = [];
  if (scenario.stageIndex !== null) {
    actions.push({ type: "select-stage", stageIndex: scenario.stageIndex });
  }
  const targetIndex = scenario.stageIndex ?? state.stageIndex;
  const stage = getCodingStage(targetIndex);
  if (!stage) return actions;
  const draft = draftOf(state, targetIndex);
  if (scenario.n !== null) actions.push({ type: "set-side", n: scenario.n });
  if (scenario.width !== null || scenario.height !== null || scenario.bits !== null) {
    actions.push({
      type: "set-transfer",
      ...(scenario.width !== null ? { width: scenario.width } : {}),
      ...(scenario.height !== null ? { height: scenario.height } : {}),
      ...(scenario.bits !== null ? { bits: scenario.bits } : {}),
    });
  }
  if (scenario.toners) {
    // Removals before additions: toggling on first can overshoot the stage's
    // slot cap when the draft is already full (e.g. [4,5,6,7] -> [0,1,2,3]).
    for (let index = 0; index < 8; index += 1) {
      const wanted = scenario.toners.includes(index);
      const loaded = draft.toners.includes(index);
      if (loaded && !wanted) actions.push({ type: "toggle-toner", index });
    }
    for (let index = 0; index < 8; index += 1) {
      const wanted = scenario.toners.includes(index);
      const loaded = draft.toners.includes(index);
      if (wanted && !loaded) actions.push({ type: "toggle-toner", index });
    }
  }
  if (scenario.table) {
    for (let sourceIndex = 0; sourceIndex < 8; sourceIndex += 1) {
      const target = scenario.table[sourceIndex] ?? TO_PAPER;
      actions.push({ type: "assign-override", sourceIndex, target });
    }
  }
  return actions;
}
