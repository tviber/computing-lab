/** Shared prerequisite rule for linear and branched lab stages. */
export function stagePrerequisitesPassed(
  passedStages: readonly number[],
  prerequisites: readonly number[],
): boolean {
  const passed = new Set(passedStages);
  return prerequisites.every((stageIndex) => passed.has(stageIndex));
}

/** Build the usual sequential prerequisite list for a 1-based stage index. */
export function previousStages(stageIndex: number): number[] {
  return Array.from({ length: Math.max(0, stageIndex - 1) }, (_, index) => index + 1);
}
