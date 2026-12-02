import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalTransport, LOCAL_LEARNER_ID } from "./localRuntime";
import { LAB_IDS } from "../../shared/lab/labMetadata";
import {
  build,
  basicGatesGraph,
  wireGraph,
  halfAdderGraph,
  referenceSolutions,
} from "../../features/calculator/domain/fixtures";
import { CALCULATOR_STAGES } from "../../features/calculator/domain/stages";
import { minimalPassingSide } from "../../features/image-coding/domain/solvability";
import { publicBadges } from "../../features/image-coding/domain/fixtures";
import { STATS_FOUNDATIONS_STAGES } from "../../features/stats-foundations/domain/stages";
import type { LocalProject } from "./specs";
import { localSpecs } from "./specs";
import { referenceStoveTable } from "../../features/lunch-shift/domain/stove";
import { DINNER_SCENARIO } from "../../features/lunch-shift/domain/dinnerScenario";
import {
  advanceRush,
  createRushState,
  type RushAction,
} from "../../features/lunch-shift/domain/rushGame";
import type { TimedRushAction } from "../../features/lunch-shift/domain/rushRun";
import type { ManualShiftAction } from "../../features/lunch-shift/domain/protocol";
import { DECODING_STAGES } from "../../features/decoding/domain/stages";
import { generatePayload } from "../../features/decoding/domain/payload";
import { seedFor } from "../../features/decoding/domain/rng";
import { priorityIndex, PRIORITY_TABLE_SIZE } from "../../features/lunch-shift/domain/priority";
import {
  CHAIN_RULE_STEPS,
  LIKELIHOOD_STEPS,
  LOGARITHM_STEPS,
} from "../../features/logistic-regression/domain/derivation";

const STORAGE_PREFIX = "computing-lab:project:v1:";

function manualRunActions(): ManualShiftAction[] {
  let state = createRushState();
  const actions: TimedRushAction[] = [];
  const act = (action: Exclude<RushAction, { type: "step" }>) => {
    const before = state;
    const next = advanceRush(state, action);
    if (next === state) return;
    actions.push({ ...action, at: before.tick });
    state = next;
  };

  while (state.tick < state.duration) {
    for (const station of [0, 1] as const) {
      const busy = state.tickets.some(
        (item) => item.status === "cooking" && item.station === station,
      );
      const queued = state.tickets.find((item) => item.status === "queued");
      if (!busy && queued) act({ type: "cook", id: queued.id, station });
    }
    const ready = state.tickets.find((item) => item.status === "ready");
    if (ready) act({ type: "serve", id: ready.id });
    state = advanceRush(state, { type: "step" });
  }
  return actions;
}

function seedProject(labId: string, project: LocalProject) {
  localStorage.setItem(STORAGE_PREFIX + labId, JSON.stringify(project));
}

function storedProject(labId: string): LocalProject {
  return JSON.parse(localStorage.getItem(STORAGE_PREFIX + labId) ?? "") as LocalProject;
}

describe("browser lab host", () => {
  beforeEach(() => localStorage.clear());

  it.each(LAB_IDS)("loads %s without network and refuses invalid stages", async (id) => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const transport = createLocalTransport(localStorage);
    const project = await transport.load<LocalProject>("browser", id);
    expect(project.passedStages).toEqual([]);
    await expect(
      transport.judge("browser", id, { stageIndex: -1, expectedGeneration: 0 }),
    ).rejects.toThrow("invalid-stage");
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });

  it("keeps the same study record as the server: attempt ordinals, KC evidence, hint opens", async () => {
    const transport = createLocalTransport(localStorage);
    const body = { stageIndex: 1, graph: basicGatesGraph(), expectedGeneration: 0 };
    const first = await transport.judge<{
      attemptNo: number;
      kcEvidence: { kc: string; status: string }[];
    }>("browser", "calculator", body);
    expect(first.attemptNo).toBe(1);
    expect(first.kcEvidence.length).toBeGreaterThan(0);
    expect(first.kcEvidence.every((item) => item.kc.startsWith("calculator."))).toBe(true);

    expect(await transport.hint?.("browser", "calculator", { stageIndex: 1, level: 1 })).toEqual({
      recorded: true,
      hintsOpened: 1,
    });
    const project = await transport.load<
      LocalProject & {
        attemptsByStage?: Record<number, number>;
        hintsByStage?: Record<number, number>;
      }
    >("browser", "calculator");
    expect(project.attemptsByStage).toEqual({ 1: 1 });
    expect(project.hintsByStage).toEqual({ 1: 1 });
  });

  it("rejects the same hint levels the server route rejects", async () => {
    const transport = createLocalTransport(localStorage);
    // level 13 is beyond any stage's hints: the classroom runtime answers 400,
    // so the browser runtime must refuse it too instead of storing it.
    await expect(
      transport.hint?.("browser", "calculator", { stageIndex: 1, level: 13 }),
    ).rejects.toThrow("invalid-hint-level");
    await expect(
      transport.hint?.("browser", "calculator", { stageIndex: 1, level: 0 }),
    ).rejects.toThrow("invalid-hint-level");
    // Nothing was persisted for the rejected levels…
    expect(localStorage.getItem(STORAGE_PREFIX + "calculator")).toBeNull();
    // …and a level inside the range still records normally.
    expect(await transport.hint?.("browser", "calculator", { stageIndex: 1, level: 1 })).toEqual({
      recorded: true,
      hintsOpened: 1,
    });
  });

  it("counts a skipped hint level as one hint, not as its ordinal", async () => {
    const transport = createLocalTransport(localStorage);
    expect(await transport.hint?.("browser", "calculator", { stageIndex: 1, level: 2 })).toEqual({
      recorded: true,
      hintsOpened: 1,
    });
  });

  it("persists drafts and passes across host recreation; rejects stale revisions and reset generations", async () => {
    const transport = createLocalTransport(localStorage);
    const body = {
      stageIndex: 1,
      graph: basicGatesGraph(),
      expectedGeneration: 0,
      expectedRevision: 0,
    };
    expect(await transport.save("browser", "calculator", body)).toMatchObject({
      applied: true,
      revision: 1,
    });
    expect(await transport.save("browser", "calculator", body)).toMatchObject({
      applied: false,
      revision: 1,
    });
    expect(await transport.judge("browser", "calculator", body)).toMatchObject({
      passed: true,
      passedStages: [1],
    });
    const fresh = createLocalTransport(localStorage);
    expect(await fresh.load("browser", "calculator")).toMatchObject({
      drafts: { 1: body.graph },
      passedStages: [1],
    });
    await fresh.reset("browser", "calculator", { scope: "lab", expectedGeneration: 0 });
    await expect(transport.judge("browser", "calculator", body)).rejects.toMatchObject({
      code: "stale-project-generation",
    });
    expect(await fresh.load("browser", "calculator")).toMatchObject({
      drafts: {},
      passedStages: [],
      projectGeneration: 1,
    });
  });

  it("uses the shared calculator evaluator for every stage and grants reusable components", async () => {
    const transport = createLocalTransport(localStorage);
    const solutions = referenceSolutions();
    for (const stage of CALCULATOR_STAGES) {
      expect(
        await transport.judge("browser", "calculator", {
          stageIndex: stage.index,
          graph: solutions[stage.index],
          expectedGeneration: 0,
        }),
      ).toMatchObject({ passed: true });
    }
    const loaded = await transport.load<LocalProject>("browser", "calculator");
    expect(loaded.passedStages).toHaveLength(CALCULATOR_STAGES.length);
    expect(loaded.unlockedSubmodules.length).toBeGreaterThan(0);
  });

  it("preserves independent calculator stages on reset and removes invalid component dependencies", async () => {
    const transport = createLocalTransport(localStorage);
    for (const [stageIndex, graph] of [
      [1, basicGatesGraph()],
      [2, halfAdderGraph()],
    ] as const)
      await transport.judge("browser", "calculator", { stageIndex, graph, expectedGeneration: 0 });
    const reset = await transport.reset<LocalProject>("browser", "calculator", {
      scope: "stage",
      stageIndex: 2,
      expectedGeneration: 0,
    });
    expect(reset.passedStages).toContain(1);
    expect(reset.passedStages).not.toContain(2);
    expect(reset.unlockedSubmodules).toEqual([]);
  });

  it("clears custom components on a full reset and rejects a late autosave without overwriting progress", async () => {
    const transport = createLocalTransport(localStorage);
    await transport.save("browser", "calculator", {
      stageIndex: 1,
      graph: wireGraph(),
      components: [{ name: "LocalWire", graph: wireGraph(), custom: true }],
      expectedGeneration: 0,
      expectedRevision: 0,
      expectedComponentsRevision: 0,
    });
    const reset = await transport.reset<LocalProject>("browser", "calculator", {
      scope: "lab",
      expectedGeneration: 0,
    });
    expect(reset.unlockedSubmodules).toEqual([]);
    expect(reset.currentStage).toBe(1);
    expect(
      await transport.save("browser", "calculator", {
        stageIndex: 1,
        graph: wireGraph(),
        expectedGeneration: 0,
        expectedRevision: 1,
      }),
    ).toMatchObject({ applied: false, projectGeneration: 1 });
    expect(await transport.load("browser", "calculator")).toMatchObject({ drafts: {} });
  });

  it("repairs calculator drafts on load when a custom component no longer exists", async () => {
    const dangling = build((b) => {
      const a = b.input("A");
      b.output("Y", b.component("Lost", { in: a })("out"));
    });
    seedProject("calculator", {
      userId: LOCAL_LEARNER_ID,
      labId: "calculator",
      currentStage: 2,
      passedStages: [1],
      drafts: { 2: dangling },
      draftRevisions: { 2: 7 },
      projectGeneration: 0,
      unlockedSubmodules: [],
      runSummaries: {},
    });
    const transport = createLocalTransport(localStorage);
    const loaded = await transport.load<LocalProject & { draftNotices?: string[] }>(
      "browser",
      "calculator",
    );
    const repaired = {
      nodes: dangling.nodes.filter((node) => node.kind !== "component"),
      edges: [],
    };
    expect(loaded).toMatchObject({
      drafts: { 2: repaired },
      draftRevisions: { 2: 8 },
      draftNotices: [expect.stringContaining("Lost")],
    });
    expect(storedProject("calculator")).toMatchObject({
      drafts: { 2: repaired },
      draftRevisions: { 2: 8 },
    });
    const again = await transport.load<LocalProject & { draftNotices?: string[] }>(
      "browser",
      "calculator",
    );
    expect(again.draftNotices).toBeUndefined();
    expect(again.draftRevisions).toMatchObject({ 2: 8 });
  });

  it("repairs other calculator drafts when a components save removes a dependency", async () => {
    const dangling = build((b) => {
      const a = b.input("A");
      b.output("Y", b.component("Lost", { in: a })("out"));
    });
    const graph = wireGraph();
    seedProject("calculator", {
      userId: LOCAL_LEARNER_ID,
      labId: "calculator",
      currentStage: 2,
      passedStages: [1],
      drafts: { 2: dangling },
      draftRevisions: { 2: 7 },
      projectGeneration: 0,
      unlockedSubmodules: [{ name: "Lost", graph, custom: true }],
      runSummaries: {},
    });
    const transport = createLocalTransport(localStorage);
    expect(
      await transport.save("browser", "calculator", {
        stageIndex: 1,
        graph,
        components: [],
        expectedGeneration: 0,
        expectedRevision: 0,
        expectedComponentsRevision: 0,
      }),
    ).toMatchObject({ applied: true, revision: 1, componentsRevision: 1 });
    expect(storedProject("calculator")).toMatchObject({
      unlockedSubmodules: [],
      drafts: {
        1: graph,
        2: { nodes: dangling.nodes.filter((node) => node.kind !== "component"), edges: [] },
      },
      draftRevisions: { 1: 1, 2: 8, components: 1 },
    });
  });

  it("grades statistics locally and unlocks the next lesson only after a passing answer", async () => {
    const transport = createLocalTransport(localStorage);
    await expect(
      transport.judge("browser", "stats-foundations", {
        stageIndex: 2,
        draft: {},
        expectedGeneration: 0,
      }),
    ).rejects.toThrow("stage-locked");
    expect(
      await transport.judge("browser", "stats-foundations", {
        stageIndex: 1,
        draft: {
          slope: 3.2,
          intercept: -22,
          answer: STATS_FOUNDATIONS_STAGES[0].question!.correct,
        },
        expectedGeneration: 0,
      }),
    ).toMatchObject({ passed: true, passedStages: [1], currentStage: 2 });
  });

  it("uses the same seeded decoding payload for display and judgement", async () => {
    const transport = createLocalTransport(localStorage);
    const stage = DECODING_STAGES[0];
    const { expected } = generatePayload(stage, seedFor(LOCAL_LEARNER_ID, "decoding", 1));
    const conceptAnswers = Object.fromEntries(
      (stage.prompts ?? []).map((prompt) => [
        prompt.id,
        prompt.options.findIndex((option) => option.correct),
      ]),
    );
    expect(
      await transport.judge("browser", "decoding", {
        stageIndex: 1,
        artifact: expected,
        conceptAnswers,
        expectedGeneration: 0,
      }),
    ).toMatchObject({ passed: true });
  });

  it("replays the manual restaurant shift and ships public final orders", async () => {
    const transport = createLocalTransport(localStorage);
    expect(
      await transport.judge("browser", "lunch-shift", {
        stageIndex: 1,
        expectedGeneration: 0,
        draft: { actions: manualRunActions() },
      }),
    ).toMatchObject({ passed: true });
    const project = await transport.load<LocalProject>("browser", "lunch-shift");
    expect(
      localSpecs["lunch-shift"].extras!({ ...project, passedStages: [1, 2, 3] }).aiOrders,
    ).toEqual(DINNER_SCENARIO.orders.map(({ id, request }) => ({ id, request })));
  });

  it("migrates legacy decoding once and fences old-tab writes while resetting all six stages", async () => {
    const transport = createLocalTransport(localStorage);
    const fresh = await transport.load<LocalProject>("browser", "decoding");
    expect(fresh).toMatchObject({ decodingRulesVersion: 3, projectGeneration: 0 });
    seedProject("decoding", {
      ...fresh,
      decodingRulesVersion: undefined,
      currentStage: 7,
      passedStages: [1, 2, 3, 4, 5, 6],
      drafts: {
        1: { code: "chr", conceptAnswers: { encoding: 0 } },
        2: { fills: { 1: "chr(n)" } },
        3: { code: "bmp" },
        4: { verdicts: [{ decoder: "image" }] },
        5: { code: "old hidden text" },
        6: { code: "single image" },
      },
      draftRevisions: { 1: 2, 2: 4, 3: 6, 4: 8, 5: 10, 6: 12 },
      projectGeneration: 7,
      runSummaries: { s1: { passed: true }, s4: { passed: true }, s6: { passed: true } },
    });
    const calculator = await transport.load<LocalProject>("browser", "calculator");
    seedProject("calculator", { ...calculator, passedStages: [1], currentStage: 2 });
    const unaffected = localStorage.getItem(STORAGE_PREFIX + "calculator");

    const loaded = await transport.load<LocalProject & { draftNotices?: string[] }>(
      "browser",
      "decoding",
    );
    const expected = {
      decodingRulesVersion: 3,
      currentStage: 1,
      passedStages: [],
      drafts: {},
      draftRevisions: {},
      projectGeneration: 8,
      runSummaries: {},
    };
    expect(loaded).toMatchObject(expected);
    expect(loaded.drafts).toEqual(expected.drafts);
    expect(loaded.draftRevisions).toEqual(expected.draftRevisions);
    expect(loaded.runSummaries).toEqual(expected.runSummaries);
    expect(loaded.draftNotices).toEqual([expect.stringContaining("六关")]);
    expect(storedProject("decoding")).toMatchObject(expected);
    const again = await transport.load<LocalProject & { draftNotices?: string[] }>(
      "browser",
      "decoding",
    );
    expect(again).toMatchObject(expected);
    expect(again.draftNotices).toBeUndefined();
    expect(localStorage.getItem(STORAGE_PREFIX + "calculator")).toBe(unaffected);
    expect(
      await transport.save("browser", "decoding", {
        stageIndex: 6,
        draft: { code: "stale single image" },
        expectedGeneration: 7,
        expectedRevision: 12,
      }),
    ).toMatchObject({ applied: false, projectGeneration: 8 });
    await expect(
      transport.judge("browser", "decoding", { stageIndex: 4, expectedGeneration: 7 }),
    ).rejects.toMatchObject({ code: "stale-project-generation" });
    expect(storedProject("decoding")).toMatchObject(expected);
  });

  it.each(["save", "judge", "reset"] as const)(
    "migrates pass-only decoding before a stale %s without requiring a load",
    async (operation) => {
      const transport = createLocalTransport(localStorage);
      const fresh = await transport.load<LocalProject>("browser", "decoding");
      seedProject("decoding", {
        ...fresh,
        decodingRulesVersion: undefined,
        passedStages: [1, 3, 4, 5, 6],
        currentStage: 7,
        projectGeneration: 4,
      });
      const result = transport[operation]("browser", "decoding", {
        stageIndex: 6,
        scope: "lab",
        draft: { code: "old" },
        expectedGeneration: 4,
        expectedRevision: 0,
      });
      if (operation === "save")
        expect(await result).toMatchObject({ applied: false, projectGeneration: 5 });
      else await expect(result).rejects.toMatchObject({ code: "stale-project-generation" });
      expect(storedProject("decoding")).toMatchObject({
        decodingRulesVersion: 3,
        passedStages: [],
        currentStage: 1,
        drafts: {},
        projectGeneration: 5,
      });
    },
  );

  it("reconciles primitive legacy decoding drafts and missing summaries without crashing", async () => {
    localStorage.setItem(
      STORAGE_PREFIX + "decoding",
      JSON.stringify({
        userId: LOCAL_LEARNER_ID,
        labId: "decoding",
        passedStages: [1, 4],
        currentStage: 5,
        drafts: { 1: "old", 2: null, 3: 42, 4: { verdicts: [] } },
        draftRevisions: { 1: 1, 4: 2 },
        projectGeneration: 0,
        unlockedSubmodules: [],
      }),
    );
    expect(await createLocalTransport(localStorage).load("browser", "decoding")).toMatchObject({
      decodingRulesVersion: 3,
      passedStages: [],
      currentStage: 1,
      drafts: {},
      draftRevisions: {},
      runSummaries: {},
      projectGeneration: 1,
    });
  });

  it("migrates decoding v2 by resetting stage six and keeping the first five", async () => {
    const transport = createLocalTransport(localStorage);
    const fresh = await transport.load<LocalProject>("browser", "decoding");
    seedProject("decoding", {
      ...fresh,
      decodingRulesVersion: 2,
      currentStage: 7,
      passedStages: [1, 2, 3, 4, 5, 6],
      drafts: {
        1: { code: "kept one" },
        5: { code: "kept five" },
        6: { code: "retired stride decoder" },
      },
      draftRevisions: { 1: 2, 5: 6, 6: 8 },
      projectGeneration: 9,
      runSummaries: { s5: { passed: true }, s6: { passed: true } },
    });
    const loaded = await transport.load<LocalProject & { draftNotices?: string[] }>(
      "browser",
      "decoding",
    );
    expect(loaded).toMatchObject({
      decodingRulesVersion: 3,
      currentStage: 6,
      passedStages: [1, 2, 3, 4, 5],
      drafts: { 1: { code: "kept one" }, 5: { code: "kept five" } },
      draftRevisions: { 1: 2, 5: 6 },
      projectGeneration: 10,
      runSummaries: { s5: { passed: true } },
      draftNotices: [expect.stringContaining("第 6 关")],
    });
    expect(
      await transport.save("browser", "decoding", {
        stageIndex: 6,
        draft: { code: "stale stride decoder" },
        expectedGeneration: 9,
        expectedRevision: 8,
      }),
    ).toMatchObject({ applied: false, projectGeneration: 10 });
  });

  it("stores lunch-shift stage-1 summaries without a literal undefined key", async () => {
    const transport = createLocalTransport(localStorage);
    const outcome = (await transport.judge("browser", "lunch-shift", {
      stageIndex: 1,
      expectedGeneration: 0,
      draft: { actions: manualRunActions() },
    })) as { testSummary: unknown };
    expect(storedProject("lunch-shift").runSummaries).toEqual({
      s1: outcome.testSummary,
      manual: outcome.testSummary,
    });
    await transport.reset("browser", "lunch-shift", {
      scope: "lab",
      expectedGeneration: 0,
    });
    expect(storedProject("lunch-shift").runSummaries).toEqual({});
  });

  it("migrates legacy restaurant progress without losing priority code", async () => {
    const transport = createLocalTransport(localStorage);
    const project = await transport.load<LocalProject>("browser", "lunch-shift");
    seedProject("lunch-shift", {
      ...project,
      lunchRulesVersion: undefined,
      currentStage: 5,
      passedStages: [1, 2, 3, 4],
      drafts: { "2": { confirmCode: "old", results: [] }, "3": { code: "priority", priority: [] } },
    });
    const migrated = await transport.load<LocalProject>("browser", "lunch-shift");
    expect(migrated).toMatchObject({
      currentStage: 1,
      passedStages: [],
      drafts: { "3": { code: "priority", priority: [] } },
      projectGeneration: 1,
    });
    expect(migrated.drafts).not.toHaveProperty("2");
    expect(await transport.load<LocalProject>("browser", "lunch-shift")).toMatchObject({
      projectGeneration: 1,
    });
  });

  it("resets pass-only legacy restaurant progress once", async () => {
    const transport = createLocalTransport(localStorage);
    const project = await transport.load<LocalProject>("browser", "lunch-shift");
    seedProject("lunch-shift", {
      ...project,
      lunchRulesVersion: undefined,
      currentStage: 5,
      passedStages: [1, 2, 3, 4],
      drafts: {},
      runSummaries: {},
    });
    expect(await transport.load<LocalProject>("browser", "lunch-shift")).toMatchObject({
      lunchRulesVersion: 1,
      currentStage: 1,
      passedStages: [],
      projectGeneration: 1,
    });
    expect(await transport.load<LocalProject>("browser", "lunch-shift")).toMatchObject({
      projectGeneration: 1,
    });
  });

  it("reports storage write failures without claiming a saved draft", async () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    } as unknown as Storage;
    await expect(
      createLocalTransport(storage).save("browser", "calculator", {
        stageIndex: 1,
        graph: wireGraph(),
        expectedGeneration: 0,
        expectedRevision: 0,
      }),
    ).rejects.toMatchObject({ code: "local-storage-full" });
  });

  it("runs the restaurant mainline with public scenario data through final unlock", async () => {
    const transport = createLocalTransport(localStorage);
    const priority = new Array<number>(PRIORITY_TABLE_SIZE);
    for (const urgent of [false, true])
      for (let wait = 0; wait <= 30; wait++)
        for (const cook of [1, 3])
          priority[priorityIndex(urgent, wait, cook)] = (urgent ? 1 : 0) + (wait >= 10 ? 1 : 0);
    const assignment = referenceStoveTable();
    const drafts = [
      { actions: manualRunActions() },
      { code: "def assign_stove(u,c,a,b): return A", assignment },
      {
        priorityCode:
          "def priority(urgent, wait, cook): return (1 if urgent else 0) + (1 if wait >= 10 else 0)",
        priority,
      },
      { assignment, priority },
    ];
    for (const [index, draft] of drafts.entries())
      expect(
        await transport.judge("browser", "lunch-shift", {
          stageIndex: index + 1,
          draft,
          expectedGeneration: 0,
        }),
      ).toMatchObject({ passed: true });
    expect(await createLocalTransport(localStorage).load("browser", "lunch-shift")).toMatchObject({
      passedStages: [1, 2, 3, 4],
    });
  });

  it("completes logistic regression including persisted training and the staged derivation bonuses", async () => {
    const transport = createLocalTransport(localStorage);
    const solved = (steps: typeof LIKELIHOOD_STEPS) =>
      Object.fromEntries(steps.map((step) => [step.id, step.correct]));
    const drafts = [
      {
        variants: {
          promo: "限时名额开抢了，老客户专享优惠，回我一声",
          prize: "恭喜您被选中，专属折扣等你领取，详情私信",
        },
      },
      {
        weights: {
          限时: 1.8,
          名额: 1.8,
          优惠: 1.8,
          领取: 1.8,
          兑换: 1.8,
          同学: -3,
          明天: -3,
          一起: -3,
        },
        bias: -0.6,
        selectedMsgId: "spam-1",
      },
      { eta: 0.1, epochs: 12 },
      {
        spam: "限时名额优惠领取兑换",
        ham: "关于活动详情，请回复确认，促销特价咨询",
      },
      { yCase: 1, ...solved(LIKELIHOOD_STEPS) },
      solved(LOGARITHM_STEPS),
      { ...solved(CHAIN_RULE_STEPS), cancelled: true },
    ];
    for (const [index, draft] of drafts.entries())
      expect(
        await transport.judge("browser", "logistic-regression", {
          stageIndex: index + 1,
          draft,
          expectedGeneration: 0,
        }),
      ).toMatchObject({ passed: true });
    expect(
      await createLocalTransport(localStorage).load("browser", "logistic-regression"),
    ).toMatchObject({
      passedStages: [1, 2, 3, 4, 5, 6, 7],
      currentStage: 7,
      trainedSettings: { eta: 0.1, epochs: 12 },
    });
  });

  it.each([["image-coding", { n: minimalPassingSide(publicBadges()) ?? 16 }]] as const)(
    "grades %s with its public gallery",
    async (labId, input) => {
      const transport = createLocalTransport(localStorage);
      expect(
        await transport.judge("browser", labId, { ...input, stageIndex: 1, expectedGeneration: 0 }),
      ).toMatchObject({ passed: true, passedStages: [1] });
      expect(await createLocalTransport(localStorage).load("browser", labId)).toMatchObject({
        passedStages: [1],
        currentStage: 2,
      });
    },
  );
});
