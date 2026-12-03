import { baselineStoveTable, checkStoveTable } from "../domain/stove.ts";
import { evaluateDelivery } from "../domain/delivery.ts";
import { evaluatePrep } from "../domain/prep.ts";
import { type Scenario } from "../domain/contracts.ts";
import { checkPriorityTable } from "../domain/priority.ts";
import type { LunchJudgeResult, LunchTestSummary } from "../domain/protocol.ts";
import { pickProbe, QUEUE_PROBES } from "../domain/queueProbes.ts";
import { QUEUE_SCENARIO } from "../domain/scenarios.ts";
import { replayRushRun } from "../domain/rushRun.ts";
import { finalRushSeeds, practiceRushSeeds, simulateRush } from "../domain/rushScenario.ts";
import { simulate } from "../domain/simulator.ts";
import {
  getLunchStage,
  lunchStageUnlocked,
  MANUAL_PASS_ON_TIME,
  QUEUE_PASS,
} from "../domain/stages.ts";
import {
  sanitizeFullAutoDraft,
  sanitizeDeliveryDraft,
  sanitizePrepDraft,
  sanitizeStoveDraft,
  sanitizeManualDraft,
  sanitizeQueueDraft,
} from "./state.ts";

import { gateStage, type JudgeProject } from "../../../shared/lab/judging.ts";

export function evaluateLunchShiftSubmission(
  project: JudgeProject<unknown>,
  stageIndex: number,
  rawDraft: unknown,
  finalScenario: Scenario,
  options?: { bypassLock?: boolean },
) {
  const gated = gateStage(
    getLunchStage(stageIndex),
    (stage) => lunchStageUnlocked(project.passedStages, stage.index),
    options,
  );
  if ("error" in gated) return gated;

  let score: number;
  let total: number;
  let passed: boolean;
  let testSummary: LunchTestSummary;
  let snapshot: unknown;

  if (stageIndex === 1) {
    const draft = sanitizeManualDraft(rawDraft);
    snapshot = draft;
    const run = replayRushRun(draft.actions);
    passed = run.report.terminal && run.report.onTime >= MANUAL_PASS_ON_TIME;
    score = run.report.onTime;
    total = run.report.total;
    testSummary = { kind: "manual", ...run.report };
  } else if (stageIndex === 2) {
    const draft = sanitizeStoveDraft(rawDraft);
    snapshot = draft;
    if (draft.assignment === null) return { error: "missing-run", status: 400 };
    const seeds = practiceRushSeeds();
    const { report } = simulateRush(seeds, draft.assignment, null);
    const baseline = simulateRush(seeds, baselineStoveTable(), null).report;
    score = report.onTime;
    total = report.total;
    passed = report.onTime >= total - 1 && report.urgentOnTime === report.urgentTotal;
    testSummary = {
      kind: "stove",
      report,
      baseline,
      savedUrgent: report.urgentOnTime - baseline.urgentOnTime,
      total,
    };
  } else if (stageIndex === 3) {
    const draft = sanitizeQueueDraft(rawDraft);
    snapshot = draft;
    const { table, errors } = checkPriorityTable(
      (rawDraft as { priority?: unknown } | null)?.priority,
    );
    if (errors.length > 0 || table === null) {
      score = 0;
      total = QUEUE_SCENARIO.orders.length;
      passed = false;
      testSummary = { kind: "queue", onTime: 0, total, errors };
    } else {
      const probeRows = QUEUE_PROBES.map((probe) => {
        const picked = pickProbe(table, probe);
        return {
          id: probe.id,
          title: probe.title,
          passed: picked === probe.answer,
          picked,
          answer: probe.answer,
        };
      });
      const passedProbes = probeRows.filter((row) => row.passed).length;

      const run = simulate(QUEUE_SCENARIO, { priority: table }).result;
      score = passedProbes;
      total = QUEUE_PROBES.length;
      passed = passedProbes >= QUEUE_PASS;
      testSummary = { kind: "queue", onTime: passedProbes, total, run, probes: probeRows };
    }
  } else if (stageIndex === 5) {
    const draft = sanitizeDeliveryDraft(rawDraft);
    const rawPair = (rawDraft as { pair?: unknown } | null)?.pair;
    if (!draft.delivery || (rawPair != null && !draft.pair)) {
      return { error: "missing-run", status: 400 };
    }
    if (draft.pair && !project.passedStages.includes(5) && !options?.bypassLock) {
      return { error: "stage-locked", status: 409 };
    }
    snapshot = draft;
    const summary = evaluateDelivery(draft.delivery, draft.pair);
    ({ score, total, passed } = summary);
    testSummary = { kind: "delivery", ...summary };
  } else if (stageIndex === 6) {
    const draft = sanitizePrepDraft(rawDraft);
    if (!draft.prep) return { error: "missing-run", status: 400 };
    snapshot = draft;
    const summary = evaluatePrep(draft.prep);
    ({ score, total, passed } = summary);
    testSummary = { kind: "prep", ...summary };
  } else {
    const draft = sanitizeFullAutoDraft(rawDraft);
    snapshot = draft;
    const { table: assignment, errors: assignmentErrors } = checkStoveTable(draft.assignment);
    const { table: priority, errors: priorityErrors } = checkPriorityTable(draft.priority);
    if (
      assignmentErrors.length > 0 ||
      priorityErrors.length > 0 ||
      assignment === null ||
      priority === null
    ) {
      return { error: "missing-run", status: 400 };
    }
    const seeds = finalRushSeeds(finalScenario.orders);
    const { state, report } = simulateRush(seeds, assignment, priority);
    const baseline = simulateRush(seeds, baselineStoveTable(), null).report;
    score = report.onTime;
    total = report.total;
    passed = report.onTime >= total - 1 && report.urgentOnTime === report.urgentTotal;
    testSummary = {
      kind: "final",
      report,
      baseline,
      served: report.onTime,
      total,
      orders: state.tickets.map((ticket) => ({
        id: ticket.orderId,
        delivered: ticket.status === "served",
        wait: ticket.deliveredAt === null ? undefined : ticket.deliveredAt - ticket.arrival,
        onTime: ticket.onTime,
      })),
    };
  }

  const result: LunchJudgeResult = {
    score,
    total,
    passed,
    testSummary,
    submissionId: "",
    currentStage: project.currentStage,
    passedStages: project.passedStages,
    unlockedComponent: null,
    aiOrders: null,
  };

  return { result, snapshot, score, total, passed };
}
