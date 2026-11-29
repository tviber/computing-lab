import { describe, expect, it } from "vitest";
import {
  baselineStoveTable,
  checkStoveTable,
  referenceStoveTable,
  STOVE_INPUTS,
  stoveValue,
} from "./stove.ts";

describe("assign_stove result table", () => {
  it("uses all 24 distinct inputs and validates every output", () => {
    expect(STOVE_INPUTS).toHaveLength(24);
    expect(new Set(STOVE_INPUTS.map((input) => JSON.stringify(input))).size).toBe(24);
    expect(checkStoveTable(referenceStoveTable()).errors).toEqual([]);
    expect(checkStoveTable(new Array(24).fill("a")).table).toBeNull();
    expect(checkStoveTable(["wait"]).table).toBeNull();
    expect(checkStoveTable(null).table).toBeNull();
  });
  it("reserves B for urgent or fast dishes while the baseline fills any free stove", () => {
    expect(stoveValue(referenceStoveTable(), false, 8, false, true)).toBe("wait");
    expect(stoveValue(baselineStoveTable(), false, 8, false, true)).toBe("B");
    expect(stoveValue(referenceStoveTable(), true, 3, false, true)).toBe("B");
    expect(stoveValue(referenceStoveTable(), false, 3, true, true)).toBe("B");
    expect(stoveValue(referenceStoveTable(), true, 8, true, false)).toBe("A");
    expect(stoveValue(referenceStoveTable(), true, 3, false, false)).toBe("wait");
  });
});
