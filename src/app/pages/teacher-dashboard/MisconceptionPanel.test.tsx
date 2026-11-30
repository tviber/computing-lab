import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";
import { MisconceptionPanel } from "./MisconceptionPanel";
import type { StudyGap, StudyPayload } from "./types";

function gap(name: string, master: StudyGap["mastery"]): StudyGap {
  return {
    userId: name,
    studentNo: name,
    name,
    status: master === "gap" ? "missing" : "demonstrated",
    attempts: master === "shaky" ? 4 : 1,
    hints: master === "shaky" ? 2 : 0,
    mastery: master,
  };
}

function payload(): StudyPayload {
  return {
    classId: "c11",
    labId: "logistic-regression",
    students: 3,
    hintTotal: 7,
    kcs: [
      {
        kc: "lr.weight-calibration",
        label: "词权校准",
        stageIndex: 2,
        mastered: 1,
        gaps: [gap("张三", "gap")],
        shaky: [gap("李四", "shaky")],
      },
      {
        kc: "lr.prior",
        label: "偏置先验",
        stageIndex: 2,
        mastered: 3,
        gaps: [],
        shaky: [],
      },
    ],
  };
}

describe("MisconceptionPanel", () => {
  it("shows shaky passes next to gaps instead of hiding them in the mastered count", () => {
    render(() => <MisconceptionPanel study={payload()} />);

    expect(screen.getByText("词权校准")).toBeInTheDocument();
    expect(screen.getByText("1 人卡住")).toBeInTheDocument();
    expect(screen.getByText("1 人勉强通过")).toBeInTheDocument();
    // The shaky student is visible by name, with the reason they are flagged.
    expect(screen.getByText("李四")).toBeInTheDocument();
    expect(screen.getByText(/第 4 次提交 · 看过 2 条提示/)).toBeInTheDocument();
    // A KC with no gaps and no shaky passes is not a row at all.
    expect(screen.queryByText("偏置先验")).toBeNull();
  });

  it("hides itself when the report has nothing to act on", () => {
    const quiet: StudyPayload = {
      ...payload(),
      kcs: payload().kcs.map((kc) => ({ ...kc, gaps: [], shaky: [], mastered: 3 })),
    };
    const { container } = render(() => <MisconceptionPanel study={quiet} />);
    expect(container.querySelector(".study-panel")).toBeNull();
  });
});
