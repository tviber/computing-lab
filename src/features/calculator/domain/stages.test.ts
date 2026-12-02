import { describe, expect, it } from "vitest";
import { CALCULATOR_STAGES, getStage, stagePrerequisites } from "./stages";

describe("calculator stage pin order", () => {
  it("places numbered pins from low bit to high bit on the canvas", () => {
    expect(getStage(4)?.inputs).toEqual(["A0", "A1", "A2", "A3", "B0", "B1", "B2", "B3"]);
    expect(getStage(4)?.outputs).toEqual(["S0", "S1", "S2", "S3", "Cout"]);
    expect(getStage(7)?.outputs).toEqual(["P0", "P1", "P2", "P3", "P4", "P5", "P6", "P7"]);
    expect(getStage(8)?.inputs.slice(-2)).toEqual(["Op0", "Op1"]);
  });

  it("keeps numeric readout buses in high-bit-first order", () => {
    const add4 = getStage(4)!;
    expect(add4.buses[0].pins).toEqual(["A3", "A2", "A1", "A0"]);
    expect(add4.buses[2].pins).toEqual(["Cout", "S3", "S2", "S1", "S0"]);

    for (const stage of CALCULATOR_STAGES.filter((candidate) => candidate.index >= 5)) {
      const operandBus = stage.buses.find((bus) => bus.name === "A");
      if (operandBus) expect(operandBus.pins).toEqual(["A3", "A2", "A1", "A0"]);
    }
  });

  it("keeps optional logic challenges beside, rather than inside, the mainline", () => {
    expect(CALCULATOR_STAGES.map((stage) => stage.index)).toEqual(
      Array.from({ length: 12 }, (_, index) => index + 1),
    );
    expect(getStage(9)?.railAfter).toBe(1);
    expect(getStage(10)?.railAfter).toBe(1);
    expect(getStage(11)?.railAfter).toBe(2);
    expect(getStage(12)?.railAfter).toBe(2);
    expect(getStage(9)?.unlockAfter).toEqual([]);
    expect(getStage(10)?.unlockAfter).toEqual([]);
    expect(getStage(11)?.unlockAfter).toEqual([2]);
    expect(getStage(12)?.unlockAfter).toEqual([2]);
  });

  it("makes basic gates independent while retaining the arithmetic progression", () => {
    expect(stagePrerequisites(getStage(1)!)).toEqual([]);
    expect(stagePrerequisites(getStage(2)!)).toEqual([]);
    for (const stage of CALCULATOR_STAGES) {
      expect(stagePrerequisites(stage)).not.toContain(1);
    }
    for (const index of [3, 4, 5, 6]) {
      expect(stagePrerequisites(getStage(index)!)).toEqual([index - 1]);
    }
    expect(stagePrerequisites(getStage(7)!)).toEqual([2, 3, 4, 5, 6]);
    expect(stagePrerequisites(getStage(8)!)).toEqual([2, 3, 4, 5, 6]);
  });

  it("states the 5-bit signed contract for negation and subtraction", () => {
    expect(getStage(5)?.description).toContain("逐位取反再加 $1$");
    expect(getStage(5)?.description).toContain("$0$ 表示零或正数，$1$ 表示负数");
    expect(getStage(5)?.details).toContain("5 位二进制补码");
    expect(getStage(5)?.details).toContain(String.raw`$1\le A\le15$`);
    expect(getStage(5)?.details).toContain("符号位");
    expect(getStage(6)?.description).toContain("Neg4");
    expect(getStage(6)?.details).toContain("5 位二进制补码");
    expect(getStage(6)?.details).toContain("$A<B$");
  });

  it("describes the half and full adders without restating the arithmetic identity", () => {
    expect(getStage(2)?.description).not.toContain(String.raw`2\,\mathrm{Carry}`);
    expect(getStage(3)?.description).not.toContain(String.raw`2\,\mathrm{Cout}`);
  });

  it("renders indexed bit names as KaTeX variables", () => {
    expect(getStage(7)?.description).toContain("$A_0$");
    expect(getStage(7)?.description).toContain("$A_3$");
    expect(getStage(7)?.description).toContain("$B_i$");
    expect(getStage(5)?.description).toContain("$R_3$");
    expect(getStage(8)?.description).toContain(String.raw`\mathrm{Op}_1`);
  });

  it("has a non-empty takeaway for every stage", () => {
    for (const stage of CALCULATOR_STAGES) {
      expect(stage.takeaway).toBeTruthy();
      expect(stage.takeaway.length).toBeGreaterThan(0);
    }
  });

  it("teaches wiring with NOT, AND, and OR, then offers XOR as a challenge", () => {
    const stage = getStage(1)!;
    expect(stage.title).toBe("认识逻辑门");
    expect(stage.englishTitle).toBe("Basic Gates");
    expect(stage.steps?.map((step) => step.id)).toEqual(["wire", "not", "and", "or"]);
    expect(stage.steps?.map((step) => step.title)).toEqual([
      "直连导线",
      "NOT 门",
      "AND 门",
      "OR 门",
    ]);
    expect(stage.steps?.every((step) => step.primitives.length <= 1)).toBe(true);

    const xor = getStage(10)!;
    expect(xor.id).toBe("xor-from-gates");
    expect(xor.track).toBe("challenge");
    expect(xor.railAfter).toBe(1);
    expect(xor.unlockAfter).toEqual([]);
    expect(xor.primitives).toEqual(["not", "and", "or"]);
    expect(xor.primitives).not.toContain("xor");
  });
});
