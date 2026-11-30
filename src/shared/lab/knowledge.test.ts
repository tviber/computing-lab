import { describe, expect, it } from "vitest";
import {
  evidenceFromParts,
  masteryOf,
  partChecks,
  type KcEvidence,
  type StageKnowledgeClaim,
} from "./knowledge";

const CLAIM: StageKnowledgeClaim = {
  stageIndex: 2,
  kcs: [
    { id: "demo.weights", label: "词权校准", summary: "分对短信", partIds: ["calibration"] },
    { id: "demo.prior", label: "偏置先验", summary: "空短信不误杀", partIds: ["prior"] },
    { id: "demo.whole", label: "整关判断", summary: "综合取舍" },
  ],
};

function demonstrated(...ids: string[]): KcEvidence[] {
  return ids.map((kc) => ({ kc, label: kc, status: "demonstrated" as const }));
}

describe("knowledge components", () => {
  it("reads only well-formed parts out of a judge summary", () => {
    expect(partChecks(null)).toBeNull();
    expect(partChecks({ detail: "no parts" })).toBeNull();
    expect(
      partChecks({
        parts: [{ id: "calibration", ok: false, detail: "4 / 6 条分对" }, { id: "broken" }, "nope"],
      }),
    ).toEqual([{ id: "calibration", ok: false, detail: "4 / 6 条分对" }]);
  });

  it("splits one attempt into per-KC status instead of a single verdict", () => {
    const evidence = evidenceFromParts(CLAIM, {
      passed: false,
      testSummary: {
        parts: [
          { id: "calibration", ok: false, detail: "4 / 6 条分对" },
          { id: "prior", ok: true, detail: "空短信 32%" },
        ],
      },
    });

    expect(evidence.map((item) => [item.kc, item.status])).toEqual([
      ["demo.weights", "missing"],
      ["demo.prior", "demonstrated"],
      ["demo.whole", "missing"],
    ]);
    expect(evidence[0].detail).toContain("4 / 6 条分对");
    // A KC without partIds cannot be split; it says so rather than pretending.
    expect(evidence[2].detail).toBe("整关未通过，未细分");
  });

  it("marks mixed parts as partial", () => {
    // A KC only reads as `partial` when it maps to several parts and some of
    // them pass. Asserting `partial` against a single-part KC would assert a
    // status the code cannot produce, which is why this case uses its own claim.
    const claim: StageKnowledgeClaim = {
      stageIndex: 3,
      kcs: [
        {
          id: "demo.split",
          label: "分档与边界",
          summary: "两档都对",
          partIds: ["split", "edge"],
        },
      ],
    };
    const mixed = evidenceFromParts(claim, {
      passed: false,
      testSummary: {
        parts: [
          { id: "split", ok: true },
          { id: "edge", ok: false, detail: "边界用例 1 / 3 对" },
        ],
      },
    });
    expect(mixed[0].status).toBe("partial");
    expect(mixed[0].detail).toContain("边界用例");
    expect(masteryOf(mixed, { attempts: 1, hintsOpened: 0 })).toBe("gap");

    const allPass = evidenceFromParts(claim, {
      passed: true,
      testSummary: {
        parts: [
          { id: "split", ok: true },
          { id: "edge", ok: true },
        ],
      },
    });
    expect(allPass[0].status).toBe("demonstrated");
  });

  it("distinguishes a clean pass from a pass that leaned on attempts and hints", () => {
    const clean = demonstrated("a", "b");
    expect(masteryOf(clean, { attempts: 1, hintsOpened: 0 })).toBe("secure");
    expect(masteryOf(clean, { attempts: 2, hintsOpened: 1 })).toBe("secure");
    expect(masteryOf(clean, { attempts: 3, hintsOpened: 0 })).toBe("shaky");
    expect(masteryOf(clean, { attempts: 1, hintsOpened: 2 })).toBe("shaky");
    expect(masteryOf([], { attempts: 1, hintsOpened: 0 })).toBe("unknown");
    expect(
      masteryOf([{ kc: "a", label: "a", status: "partial" }], { attempts: 1, hintsOpened: 0 }),
    ).toBe("gap");
  });
});
