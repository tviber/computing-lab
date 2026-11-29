import { fireEvent, render, screen, within } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as logisticRegression from "../domain/logisticRegression.ts";
import type { TrainDraft } from "../domain/protocol.ts";
import { LOGISTIC_REGRESSION_STAGES } from "../domain/stages.ts";
import { TrainPanel } from "./TrainPanel.tsx";

const TRAIN_STAGE = LOGISTIC_REGRESSION_STAGES[2];

function renderTrainPanel(
  draft: () => TrainDraft,
  onChange: (next: TrainDraft) => void = () => {},
) {
  return render(() => (
    <TrainPanel
      draft={draft()}
      hasNextStage
      onBonusStage={() => {}}
      onChange={onChange}
      onNextStage={() => {}}
      onSubmit={() => {}}
      passed={false}
      result={null}
      stage={TRAIN_STAGE}
      submitting={false}
    />
  ));
}

describe("TrainPanel deferred parameter consistency", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps the previous loss on screen and blocks submit until the new params settle", () => {
    vi.useFakeTimers();
    const [draft, setDraft] = createSignal<TrainDraft>({
      eta: 0.1,
      epochs: 12,
      inspectEpoch: 12,
      showBgd: false,
    });

    renderTrainPanel(draft, setDraft);
    expect(screen.getByRole("button", { name: "提交第 3 关判定" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "记录当前结果作对照" }));
    flush();
    const lossRow = () => screen.getByRole("row", { name: /验证损失/ });
    const lossCells = () =>
      within(lossRow())
        .getAllByRole("cell")
        .map((cell) => cell.textContent);
    const recordedLoss = lossCells()[1];
    expect(lossCells()).toEqual([recordedLoss, recordedLoss]);

    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "学习率预设" })).getByRole("radio", {
        name: /偏大/,
      }),
    );
    flush();

    // The badge switches immediately and submit locks, while the numbers on
    // screen still describe the settled run rather than the pending one.
    expect(screen.getAllByText("正在重新计算…").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "正在重新计算…" })).toBeDisabled();
    expect(lossCells()).toEqual([recordedLoss, recordedLoss]);

    vi.runAllTimers();
    flush();

    expect(screen.queryAllByText("正在重新计算…")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "提交第 3 关判定" })).toBeEnabled();
    expect(lossCells()[1]).not.toBe(recordedLoss);
    expect(screen.getByText(/本次只改变了：学习率/)).toBeInTheDocument();
  });

  it("compares training against the all-zero and majority-class baselines", () => {
    const realRun = logisticRegression.trainLogisticRegression({
      trainCount: logisticRegression.MAX_SAMPLE_SIZE,
      eta: 0.1,
      epochs: 12,
      threshold: 0.5,
      includeTrace: true,
      includeBgd: false,
    });
    const lastIdx = realRun.epochsHistory.length - 1;
    const tweakedHistory = realRun.epochsHistory.map((ep, idx) =>
      idx === lastIdx
        ? {
            ...ep,
            valLoss: 0.55,
            valMetrics: { ...ep.valMetrics, tp: 40, tn: 230, fp: 28, fn: 2, accuracy: 0.9 },
          }
        : ep,
    );
    vi.spyOn(logisticRegression, "trainLogisticRegression").mockReturnValueOnce({
      ...realRun,
      epochsHistory: tweakedHistory,
    });

    renderTrainPanel(() => ({ eta: 0.1, epochs: 12, inspectEpoch: 12, showBgd: false }));

    const baselines = screen.getByRole("group", { name: "训练前后验证短信表现对比" });
    expect(within(baselines).getByText("训练前（全 0 权重）")).toBeInTheDocument();
    expect(within(baselines).getByText("多数类基线（不学词）")).toBeInTheDocument();
    expect(within(baselines).getByText(/分对 270 \/ 300 条（90\.0%）/)).toBeInTheDocument();

    const baselinePct = (realRun.baselineAcc * 100).toFixed(1);
    expect(
      within(baselines).getByText(new RegExp(`已超过 ${baselinePct}% 多数类基线`)),
    ).toBeInTheDocument();
    expect(within(baselines).getByText(/BCE 0\.5500/)).toBeInTheDocument();
  });
});
