import { describe, expect, it } from "vitest";
import { checkPrepTable, evaluatePrep, expectedPrep, PREP_CASES, replayPrep } from "./prep.ts";

const scenario = (id: string) => PREP_CASES.find((entry) => entry.id === id)!;

describe("warming rack rules", () => {
  it("selects among eligible dishes and breaks ties with the most recent order", () => {
    expect(PREP_CASES.map(expectedPrep)).toEqual([
      "牛肉面",
      "鸡腿饭",
      null,
      null,
      "牛肉面",
      "鸡腿饭",
      null,
      "鸡腿饭",
    ]);
    expect(
      expectedPrep({
        recentOrders: [
          "牛肉面",
          "牛肉面",
          "牛肉面",
          "鸡腿饭",
          "鸡腿饭",
          "蛋炒饭",
          "鸡腿饭",
          "鸡腿饭",
          "蛋炒饭",
          "蛋炒饭",
          "鸡腿饭",
          "鸡腿饭",
          "牛肉面",
        ],
        warmingRack: [],
      }),
    ).toBe("鸡腿饭");
    expect(
      expectedPrep({
        recentOrders: [
          "牛肉面",
          "牛肉面",
          "鸡腿饭",
          "蛋炒饭",
          "鸡腿饭",
          "蛋炒饭",
          "鸡腿饭",
          "蛋炒饭",
          "鸡腿饭",
          "蛋炒饭",
          "鸡腿饭",
          "蛋炒饭",
        ],
        warmingRack: [
          { dish: "鸡腿饭", age: 2 },
          { dish: "蛋炒饭", age: 4 },
        ],
      }),
    ).toBeNull();
  });

  it("awards credit for learning the policy and reports actual saved time and spoiled portions", () => {
    const choices = PREP_CASES.map(expectedPrep);
    expect(checkPrepTable(choices).table).toEqual(choices);
    expect(evaluatePrep(choices)).toMatchObject({ passed: true, score: 8, wasted: 2 });
    const baseline = evaluatePrep(choices.map(() => null));
    expect(baseline.passed).toBe(false);
    expect(baseline.seconds).toBeGreaterThan(evaluatePrep(choices).seconds);
  });

  it("rejects malformed tables instead of guessing what Python meant", () => {
    const choices: unknown[] = PREP_CASES.map(expectedPrep);
    expect(checkPrepTable(choices.slice(1)).table).toBeNull();
    for (const invalidChoice of [undefined, true, "None", "鱼", {}]) {
      choices[0] = invalidChoice;
      expect(checkPrepTable(choices)).toMatchObject({
        table: null,
        error: expect.stringContaining("牛肉面热卖"),
      });
    }
  });

  it("uses prewarmed beef in 2 seconds and consumes its slot", () => {
    const hot = replayPrep(scenario("noodle-rush"), "牛肉面");
    expect(hot.steps[0]).toMatchObject({ kind: "decision", outcome: "stocked" });
    expect(hot.steps[1]).toMatchObject({
      kind: "order",
      hit: true,
      cook: 2,
      rack: [null, null, null],
    });
    expect(replayPrep(scenario("noodle-rush"), null).seconds).toBe(8);
  });

  it("expires at the TTL before placing new stock and before matching new orders", () => {
    const instant = replayPrep(scenario("expiry-boundary"), "牛肉面");
    expect(instant.steps[0]).toMatchObject({
      expired: ["牛肉面"],
      outcome: "stocked",
      rack: [
        { dish: "牛肉面", age: 0 },
        { dish: "鸡腿饭", age: 4 },
        { dish: "蛋炒饭", age: 3 },
      ],
    });
    const later = replayPrep(scenario("aging-stock"), "鸡腿饭");
    expect(later.steps[1]).toMatchObject({ at: 1, expired: ["蛋炒饭"], hit: false, cook: 3 });
    const stockout = replayPrep(scenario("too-little-evidence"), "牛肉面");
    expect(stockout.steps[1]).toMatchObject({ expired: ["牛肉面"], hit: false, cook: 8 });
    expect(stockout.wasted).toBe(1);
  });

  it("keeps the existing stock when the rule chooses a duplicate or tries to fill a full rack", () => {
    expect(replayPrep(scenario("already-stocked"), "牛肉面").steps[0]).toMatchObject({
      outcome: "duplicate",
      rack: [{ dish: "牛肉面", age: 6 }, null, null],
    });
    expect(replayPrep(scenario("rack-full"), "牛肉面").steps[0]).toMatchObject({
      outcome: "full",
      rack: scenario("rack-full").warmingRack,
    });
  });
});
