import {
  advanceRush,
  createRushState,
  MANUAL_RUSH_DURATION,
  rushReport,
  type RushAction,
  type RushReport,
  type RushState,
} from "./rushGame.ts";

export type TimedRushAction = { at: number } & Exclude<RushAction, { type: "step" }>;

function safeTick(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MANUAL_RUSH_DURATION, Math.trunc(value)));
}

function sortActions(actions: readonly TimedRushAction[]): TimedRushAction[] {
  return [...actions]
    .filter((action) => action && typeof action === "object")
    .map((action) => ({ ...action, at: safeTick(action.at) }))
    .sort((left, right) => left.at - right.at);
}

/**
 * Replays a manual run from its action log. Tick timestamps are data, so
 * the server can re-check a round without trusting the browser summary.
 */
export function replayRush(actions: readonly TimedRushAction[]): RushState {
  let state = createRushState();
  const ordered = sortActions(actions);
  let index = 0;
  let guard = 0;

  while (state.tick < state.duration && guard < state.duration * 4) {
    guard++;
    const next = ordered[index];
    if (next && next.at <= state.tick) {
      state = advanceRush(state, next);
      index++;
      continue;
    }
    state = advanceRush(state, { type: "step" });
  }

  while (index < ordered.length) index++;
  return state;
}

export function replayRushRun(actions: readonly TimedRushAction[]): {
  state: RushState;
  report: RushReport;
} {
  const state = replayRush(actions);
  return { state, report: rushReport(state) };
}
