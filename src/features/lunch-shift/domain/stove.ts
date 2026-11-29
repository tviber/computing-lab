/** The browser evaluates the pure Python function over these 24 inputs. */
export type StoveChoice = "A" | "B" | "wait";
export type StoveInput = {
  urgent: boolean;
  cook: 3 | 5 | 8;
  stove_a_free: boolean;
  stove_b_free: boolean;
};
export const STOVE_INPUTS: readonly StoveInput[] = [false, true].flatMap((urgent) =>
  ([3, 5, 8] as const).flatMap((cook) =>
    [false, true].flatMap((stove_a_free) =>
      [false, true].map((stove_b_free) => ({ urgent, cook, stove_a_free, stove_b_free })),
    ),
  ),
);
export const STOVE_STARTER_CODE = `def assign_stove(urgent, cook, stove_a_free, stove_b_free):
    # cook 是这道菜要煮几秒：蛋炒饭 3、鸡腿饭 5、牛肉面 8
    # 先试试：哪口灶空着就放哪口，看看加急单为什么会被堵住
    if stove_a_free:
        return "A"
    if stove_b_free:
        return "B"
    return "wait"
`;
export const STOVE_REFERENCE_CODE = `def assign_stove(urgent, cook, stove_a_free, stove_b_free):
    # 快菜、加急优先走 B；普通牛肉面和鸡腿饭只走 A
    if urgent or cook <= 3:
        if stove_b_free:
            return "B"
        if stove_a_free:
            return "A"
    elif stove_a_free:
        return "A"
    return "wait"
`;
export function baselineStoveTable(): StoveChoice[] {
  return STOVE_INPUTS.map((input) =>
    input.stove_a_free ? "A" : input.stove_b_free ? "B" : "wait",
  );
}
export function referenceStoveTable(): StoveChoice[] {
  return STOVE_INPUTS.map((input) => {
    if (input.urgent || input.cook <= 3) {
      if (input.stove_b_free) return "B";
      if (input.stove_a_free) return "A";
    } else if (input.stove_a_free) return "A";
    return "wait";
  });
}
export function checkStoveTable(raw: unknown): { table: StoveChoice[] | null; errors: string[] } {
  if (!Array.isArray(raw) || raw.length !== STOVE_INPUTS.length) {
    return {
      table: null,
      errors: ["先运行一次 assign_stove。它会用 24 种情况检查你的分灶规则。"],
    };
  }
  const table: StoveChoice[] = [];
  for (const [index, value] of raw.entries()) {
    if (value !== "A" && value !== "B" && value !== "wait") {
      return {
        table: null,
        errors: [
          `assign_stove 的第 ${index + 1} 种情况返回了 ${String(value)}，只能返回 "A"、"B" 或 "wait"。`,
        ],
      };
    }
    table.push(value);
  }
  return { table, errors: [] };
}
/** cook is the advertised 3/5/8 category, not the stage's 100-ms clock. */
export function stoveValue(
  table: readonly StoveChoice[],
  urgent: boolean,
  cook: number,
  aFree: boolean,
  bFree: boolean,
): StoveChoice {
  const cookIndex = cook <= 3 ? 0 : cook <= 5 ? 1 : 2;
  return table[(urgent ? 12 : 0) + cookIndex * 4 + (aFree ? 2 : 0) + (bFree ? 1 : 0)] ?? "wait";
}
