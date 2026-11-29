import { describe, expect, it } from "vitest";
import { openMemoryDb, newId } from "../../db/client.ts";
import { getOrCreateProject, saveStageDraft } from "../pipeline.ts";
import { judgeLunchShiftSubmission } from "./judge.ts";
import {
  priorityIndex,
  PRIORITY_TABLE_SIZE,
} from "../../../src/features/lunch-shift/domain/priority.ts";
import {
  COMPENSATE_TABLE_SIZE,
  compensateLateOrdersFromRush,
} from "../../../src/features/lunch-shift/domain/compensate.ts";
import {
  advanceRush,
  createRushState,
  type RushAction,
} from "../../../src/features/lunch-shift/domain/rushGame.ts";
import {
  finalRushSeeds,
  simulateRush,
} from "../../../src/features/lunch-shift/domain/rushScenario.ts";
import {
  baselineStoveTable,
  referenceStoveTable,
} from "../../../src/features/lunch-shift/domain/stove.ts";
import { FINAL_PUBLIC_ORDERS } from "./hiddenSet.ts";

function setupProject(passedStages: number[] = []) {
  const db = openMemoryDb();
  db.prepare("INSERT INTO users (id, student_no, name, password_hash) VALUES (?, ?, ?, ?)").run(
    newId(),
    "s1",
    "学生",
    "x",
  );
  const userId = (db.prepare("SELECT id FROM users").get() as { id: string }).id;
  const project = getOrCreateProject(db, userId, "class-1", "lunch-shift");
  return { db, project: { ...project, passedStages } };
}
function tableFor(fn: (urgent: boolean, wait: number, cook: number) => number): number[] {
  const table = new Array(PRIORITY_TABLE_SIZE);
  for (const urgent of [false, true])
    for (let wait = 0; wait <= 30; wait++)
      for (const cook of [1, 3]) table[priorityIndex(urgent, wait, cook)] = fn(urgent, wait, cook);
  return table;
}
const balanced = tableFor((u, w) => (u ? 1 : 0) + (w >= 10 ? 1 : 0));
function manualActions(maxTicketId = Number.POSITIVE_INFINITY) {
  let state = createRushState();
  const actions: ({ at: number } & Exclude<RushAction, { type: "step" }>)[] = [];
  const act = (action: Exclude<RushAction, { type: "step" }>) => {
    const next = advanceRush(state, action);
    if (next !== state) actions.push({ ...action, at: state.tick });
    state = next;
  };
  while (state.tick < state.duration) {
    for (const station of [0, 1] as const) {
      const queued = state.tickets.find(
        (ticket) => ticket.id <= maxTicketId && ticket.status === "queued",
      );
      if (queued) act({ type: "cook", id: queued.id, station });
    }
    const ready = state.tickets.find(
      (ticket) => ticket.id <= maxTicketId && ticket.status === "ready",
    );
    if (ready) act({ type: "serve", id: ready.id });
    state = advanceRush(state, { type: "step" });
  }
  return actions;
}
const finalDraft = (assignment = referenceStoveTable(), priority = balanced) => ({
  assignCode: "rule",
  assignment,
  queueCode: "priority",
  priority,
});

describe("lunch-shift authoritative replay", () => {
  it("replays manual actions, records stars, and refuses forged summary claims", () => {
    const { db, project } = setupProject();
    const result = judgeLunchShiftSubmission(db, project, 1, { actions: manualActions() });
    expect(result).toMatchObject({ passed: true, testSummary: { kind: "manual", terminal: true } });
    if ("error" in result || result.testSummary.kind !== "manual") throw Error("manual summary");
    expect(result.testSummary.stars).toBeGreaterThanOrEqual(1);
    expect(result.testSummary.delivered + result.testSummary.lost).toBe(result.total);
    expect(
      judgeLunchShiftSubmission(db, project, 1, { actions: [], onTime: 99, stars: 3 }),
    ).toMatchObject({ passed: false });
  });
  it("passes stage 1 at five on-time orders so beginners can miss three", () => {
    const { db, project } = setupProject();
    const result = judgeLunchShiftSubmission(db, project, 1, { actions: manualActions(5) });
    expect(result).toMatchObject({ passed: true });
    if ("error" in result || result.testSummary.kind !== "manual") throw Error("manual summary");
    expect(result.testSummary).toMatchObject({ onTime: 5, lost: 3, total: 8 });
    expect(result.testSummary.stars).toBe(1);
  });
  it("still rejects stage 1 at four on-time orders", () => {
    const { db, project } = setupProject();
    expect(judgeLunchShiftSubmission(db, project, 1, { actions: manualActions(4) })).toMatchObject({
      passed: false,
    });
  });
  it("requires valid assignment tables without storing malformed submissions", () => {
    const { db, project } = setupProject([1]);
    for (const assignment of [null, [], Array(24).fill("C"), Array(24).fill(0)]) {
      expect(judgeLunchShiftSubmission(db, project, 2, { code: "rule", assignment })).toMatchObject(
        { error: "missing-run" },
      );
    }
    expect(db.prepare("SELECT COUNT(*) AS n FROM submissions").get()).toMatchObject({ n: 0 });
  });
  it("separates a useful reserved lane from baseline and never-dispatch rules", () => {
    const { db, project } = setupProject([1]);
    expect(
      judgeLunchShiftSubmission(db, project, 2, { code: "rule", assignment: baselineStoveTable() }),
    ).toMatchObject({ passed: false });
    expect(
      judgeLunchShiftSubmission(db, project, 2, {
        code: "rule",
        assignment: Array(24).fill("wait"),
      }),
    ).toMatchObject({ passed: false });
    const result = judgeLunchShiftSubmission(db, project, 2, {
      code: "rule",
      assignment: referenceStoveTable(),
    });
    expect(result).toMatchObject({ passed: true, passedStages: [1, 2], aiOrders: null });
    if ("error" in result || result.testSummary.kind !== "stove") throw Error("stove summary");
    expect(result.testSummary.savedUrgent).toBeGreaterThan(0);
    expect(result.testSummary.report.onTime).toBe(result.testSummary.report.total);
    expect(result.testSummary.report.urgentOnTime).toBe(result.testSummary.report.urgentTotal);
  });
  it("preserves the priority probes and ships dinner orders only after stage 3", () => {
    const { db, project } = setupProject([1, 2]);
    expect(
      judgeLunchShiftSubmission(db, project, 3, { code: "rule", priority: tableFor(() => 0) }),
    ).toMatchObject({ passed: false, score: 9 });
    expect(
      judgeLunchShiftSubmission(db, project, 3, { code: "rule", priority: tableFor((u) => +u) }),
    ).toMatchObject({ passed: false, score: 3 });
    expect(
      judgeLunchShiftSubmission(db, project, 3, { code: "rule", priority: balanced }),
    ).toMatchObject({ passed: true, score: 12, aiOrders: FINAL_PUBLIC_ORDERS });
  });
  it("locks the full-auto stage and rejects missing compiled rules", () => {
    const { db, project } = setupProject([1]);
    expect(judgeLunchShiftSubmission(db, project, 4, finalDraft())).toMatchObject({
      error: "stage-locked",
    });
    expect(
      judgeLunchShiftSubmission(db, { ...project, passedStages: [1, 2, 3] }, 4, {}),
    ).toMatchObject({ error: "missing-run" });
  });
  it("grades dinner with the exact same engine as the visible stage", () => {
    const { db, project } = setupProject([1, 2, 3]);
    const draft = finalDraft();
    const expected = simulateRush(
      finalRushSeeds(FINAL_PUBLIC_ORDERS),
      draft.assignment,
      draft.priority,
    );
    const result = judgeLunchShiftSubmission(db, project, 4, draft);
    expect(result).toMatchObject({
      passed: true,
      score: expected.report.onTime,
      testSummary: { kind: "final", report: expected.report },
    });
    if ("error" in result || result.testSummary.kind !== "final") throw Error("final summary");
    expect(result.testSummary.report.onTime).toBe(result.testSummary.report.total);
    expect(result.testSummary.report.urgentOnTime).toBe(result.testSummary.report.urgentTotal);
    expect(
      judgeLunchShiftSubmission(
        db,
        project,
        4,
        finalDraft(
          baselineStoveTable(),
          tableFor(() => 0),
        ),
      ),
    ).toMatchObject({ passed: false });
  });
  it("requires stage 4 for compensation and replays its actual problem orders", () => {
    const { db, project } = setupProject([1, 2, 3]);
    const compensation = { code: "rule", compensate: Array(COMPENSATE_TABLE_SIZE).fill(0) };
    expect(judgeLunchShiftSubmission(db, project, 5, compensation)).toMatchObject({
      error: "stage-locked",
    });
    const draft = finalDraft(
      baselineStoveTable(),
      tableFor(() => 0),
    );
    saveStageDraft(db, project, 4, draft);
    const saved = {
      ...getOrCreateProject(db, project.userId, project.classId, "lunch-shift"),
      passedStages: [1, 2, 3, 4],
    };
    const expected = compensateLateOrdersFromRush(
      simulateRush(finalRushSeeds(FINAL_PUBLIC_ORDERS), draft.assignment, draft.priority).state,
    );
    expect(expected.length).toBeGreaterThan(0);
    const result = judgeLunchShiftSubmission(db, saved, 5, compensation);
    if ("error" in result || result.testSummary.kind !== "compensate")
      throw Error("compensation summary");
    expect(result.testSummary.orders?.map(({ id, overtime }) => ({ id, overtime }))).toEqual(
      expected.map(({ id, overtime }) => ({ id, overtime })),
    );
  });
  it("leaves nothing to compensate after a perfect reference dinner", () => {
    const { db, project } = setupProject([1, 2, 3, 4]);
    const draft = finalDraft();
    saveStageDraft(db, project, 4, draft);
    const saved = {
      ...getOrCreateProject(db, project.userId, project.classId, "lunch-shift"),
      passedStages: [1, 2, 3, 4],
    };
    const expected = compensateLateOrdersFromRush(
      simulateRush(finalRushSeeds(FINAL_PUBLIC_ORDERS), draft.assignment, draft.priority).state,
    );
    expect(expected).toHaveLength(0);
    const result = judgeLunchShiftSubmission(db, saved, 5, {
      code: "rule",
      compensate: Array(COMPENSATE_TABLE_SIZE).fill(0),
    });
    if ("error" in result || result.testSummary.kind !== "compensate")
      throw Error("compensation summary");
    expect(result.testSummary.orders).toEqual([]);
  });
});
