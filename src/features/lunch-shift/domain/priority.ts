const PRIORITY_WAITS = 31;
const PRIORITY_COOKS = [1, 3] as const;
export const PRIORITY_TABLE_SIZE = 2 * PRIORITY_WAITS * PRIORITY_COOKS.length;

export function priorityIndex(urgent: boolean, wait: number, cook: number): number {
  const urgentIndex = urgent ? 1 : 0;
  const cookIndex = cook === 3 ? 1 : 0;
  return urgentIndex * PRIORITY_WAITS * PRIORITY_COOKS.length + wait * 2 + cookIndex;
}

export function priorityValue(
  table: readonly number[],
  urgent: boolean,
  wait: number,
  cook: number,
): number {
  const clampedWait = Math.max(0, Math.min(PRIORITY_WAITS - 1, Math.trunc(wait)));
  return table[priorityIndex(urgent, clampedWait, cook === 3 ? 3 : 1)];
}

export const MAX_CODE_CHARS = 8000;

export const PRIORITY_STARTER_CODE = `def priority(urgent, wait, cook):
    # 返回分数。分高的先做；同分就谁先来谁先做
    # urgent：True 是加急，False 是普通
    # wait：0 是刚到，30 是快超时
    # cook：1 是短菜，3 是长菜，不是秒数
    score = 0
    if urgent:
        score = 0      # 加急给几分？
    return score
`;

export const PRIORITY_REFERENCE_CODE = `def priority(urgent, wait, cook):
    # 加急加 1 分；wait 过 10 再加 1 分
    return (1 if urgent else 0) + (1 if wait >= 10 else 0)
`;

export function checkPriorityTable(raw: unknown): { table: number[] | null; errors: string[] } {
  if (!Array.isArray(raw) || raw.length !== PRIORITY_TABLE_SIZE) {
    return {
      table: null,
      errors: ["先跑一次 priority。它要给每种排队情况打分。"],
    };
  }
  const table: number[] = [];
  for (const [index, value] of raw.entries()) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return {
        table: null,
        errors: [`priority 的第 ${index + 1} 个值没有返回数字。看看是不是有分支漏了 return。`],
      };
    }
    table.push(value);
  }
  return { table, errors: [] };
}

export function sanitizePriorityTable(raw: unknown): number[] | null {
  return checkPriorityTable(raw).table;
}
