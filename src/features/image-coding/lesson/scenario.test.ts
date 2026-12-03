import { describe, expect, it } from "vitest";
import { nnTable } from "../domain/quantize.ts";
import { codingScenarioActions, encodeCodingScenario, parseCodingScenario } from "./scenario.ts";
import { createImageCodingLessonState, draftOf, transitionImageCodingLesson } from "./state.ts";

describe("parseCodingScenario", () => {
  it("reads every documented parameter", () => {
    expect(
      parseCodingScenario({
        stage: "4",
        n: "12",
        w: "8",
        h: "6",
        bits: "2",
        toners: "1,2",
        table: "0,1,2,3,2,1,1,-1",
      }),
    ).toEqual({
      stageIndex: 4,
      n: 12,
      width: 8,
      height: 6,
      bits: 2,
      toners: [1, 2],
      table: [0, 1, 2, 3, 2, 1, 1, -1],
    });
  });

  it("ignores anything out of range instead of throwing", () => {
    expect(
      parseCodingScenario({
        stage: "9",
        n: "99",
        w: "1",
        h: "abc",
        bits: "4",
        toners: "1,99",
        table: "1,2,3",
      }),
    ).toEqual({
      stageIndex: null,
      n: null,
      width: null,
      height: null,
      bits: null,
      toners: null,
      table: null,
    });
  });

  it("treats empty query params as absent, not as side 2", () => {
    // `?n=`, `?w=`, `?h=` parse to "" and Number("") is 0; clamping that to
    // MIN_SIDE would silently override the student's draft with 2.
    expect(parseCodingScenario({ n: "", w: "", h: "", bits: "", stage: "" })).toEqual({
      stageIndex: null,
      n: null,
      width: null,
      height: null,
      bits: null,
      toners: null,
      table: null,
    });
    expect(parseCodingScenario({ n: null, w: null, h: null }).n).toBeNull();
    expect(parseCodingScenario({ n: "  " }).n).toBeNull();
  });

  it("round-trips through the query string form", () => {
    const scenario = {
      stageIndex: 5,
      n: 8,
      width: 4,
      height: 5,
      bits: 2 as const,
      toners: [1, 6],
      table: null,
    };
    const search = encodeCodingScenario(scenario);
    expect(parseCodingScenario(search)).toEqual(scenario);
  });

  it("omits empty fields from the encoded query", () => {
    expect(
      encodeCodingScenario({
        stageIndex: 1,
        n: null,
        width: null,
        height: null,
        bits: null,
        toners: null,
        table: null,
      }),
    ).toEqual({
      stage: 1,
    });
  });
});

describe("codingScenarioActions", () => {
  it("drops the whole scenario when the stage is locked", () => {
    const state = createImageCodingLessonState(1, false);
    const actions = codingScenarioActions(state, { ...parseCodingScenario({ stage: "4" }), n: 8 });
    expect(actions).toEqual([]);
  });

  it("selects the stage, then applies the draft fields", () => {
    const state = createImageCodingLessonState(1, true);
    state.passedStages = [1, 2, 3, 4];
    const actions = codingScenarioActions(state, {
      stageIndex: 5,
      n: 8,
      width: 4,
      height: 5,
      bits: 2,
      toners: null,
      table: null,
    });
    expect(actions[0]).toEqual({ type: "select-stage", stageIndex: 5 });
    expect(actions[1]).toEqual({ type: "set-side", n: 8 });
    expect(actions[2]).toEqual({ type: "set-transfer", width: 4, height: 5, bits: 2 });
  });

  it("toggles cartridges only where the scenario differs", () => {
    const state = createImageCodingLessonState(1, true);
    state.passedStages = [1, 2];
    const actions = codingScenarioActions(state, { ...parseCodingScenario({ toners: "1,6" }) });
    expect(actions.filter((action) => action.type === "toggle-toner")).toEqual([
      { type: "toggle-toner", index: 1 },
      { type: "toggle-toner", index: 6 },
    ]);
  });

  it("empties the old loadout before filling a new one, so a full slot never blocks", () => {
    // Draft already holds 4 toners; a share link asks for 4 different ones.
    // Removals must run first or the additions would hit the 4-slot cap.
    const state = createImageCodingLessonState(3, true);
    state.passedStages = [1, 2];
    const primed = codingScenarioActions(state, {
      ...parseCodingScenario({}),
      stageIndex: 3,
      toners: [4, 5, 6, 7],
    }).reduce((s, action) => transitionImageCodingLesson(s, action), state);
    expect(draftOf(primed).toners).toEqual([4, 5, 6, 7]);

    const actions = codingScenarioActions(primed, {
      ...parseCodingScenario({}),
      stageIndex: 3,
      toners: [0, 1, 2, 3],
    });
    const order = actions
      .filter((action) => action.type === "toggle-toner")
      .map((action) => (action as { type: "toggle-toner"; index: number }).index);
    expect(order).toEqual([4, 5, 6, 7, 0, 1, 2, 3]);

    const applied = actions.reduce((s, action) => transitionImageCodingLesson(s, action), primed);
    expect(draftOf(applied).toners).toEqual([0, 1, 2, 3]);
  });

  it("replays a mapping table through the reducer without exceeding the quota", () => {
    // The scenario carries all eight rows; the reducer itself decides which ones
    // are real edits, so a default table replays to an unedited draft.
    const defaults = nnTable([0, 1, 2, 3]);
    const replay = (table: number[]) =>
      codingScenarioActions(createImageCodingLessonState(4, true), {
        ...parseCodingScenario({ table: table.join(",") }),
      }).reduce(
        (state, action) => transitionImageCodingLesson(state, action),
        createImageCodingLessonState(4, true),
      );

    expect(draftOf(replay(defaults)).table).toEqual(defaults);

    const changed = [...defaults];
    changed[0] = -1;
    expect(draftOf(replay(changed)).table).toEqual(changed);
  });

  it("leaves the draft untouched for an empty scenario", () => {
    const state = createImageCodingLessonState(1, true);
    expect(codingScenarioActions(state, parseCodingScenario({}))).toEqual([]);
    expect(draftOf(state).n).toBeNull();
  });
});
