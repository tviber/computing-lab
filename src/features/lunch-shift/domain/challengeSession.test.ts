import { describe, expect, it } from "vitest";
import { referenceStoveTable } from "./stove.ts";
import { PRIORITY_TABLE_SIZE } from "./priority.ts";
import {
  advanceChallengeSession,
  chooseChallengeOffer,
  chooseChallengeUpgrade,
  createChallengeSession,
  canContinueChallengeWave,
  continueChallengeWave,
  queueChallengeRules,
  rescueChallenge,
  replayChallengeSession,
} from "./challengeSession.ts";

const rules = {
  assignment: referenceStoveTable(),
  priority: Array<number>(PRIORITY_TABLE_SIZE).fill(0),
};
function steps(session: ReturnType<typeof createChallengeSession>, count: number) {
  for (let i = 0; i < count; i++) {
    if (session.awaitingDecision) {
      session = chooseChallengeOffer(session, "rest");
      if (session.wave % 3 === 0) session = chooseChallengeUpgrade(session, "runner");
      session = continueChallengeWave(session);
    }
    session = advanceChallengeSession(session);
  }
  return session;
}
describe("live challenge sessions", () => {
  it("replays a seed exactly and has a visible prelude, burst and breather", () => {
    const first = createChallengeSession({ ...rules, seed: "class-a" });
    expect(first.phase).toBe("prelude");
    expect(first.state.tickets.every((ticket) => ticket.arrival >= 30)).toBe(true);
    expect(steps(first, 30).phase).toBe("burst");
    expect(steps(first, 120).phase).toBe("breather");
    expect(steps(first, 500)).toEqual(
      steps(createChallengeSession({ ...rules, seed: "class-a" }), 500),
    );
  });
  it("continues beyond 65 seconds and ends only when three orders fail", () => {
    let good = createChallengeSession({ ...rules, seed: "long-run" });
    good = steps(good, 651);
    expect(good.state.tick).toBe(651);
    expect(good.ended).toBe(false);
    let waiting = createChallengeSession({
      assignment: Array(24).fill("wait"),
      priority: null,
      seed: "closed",
    });
    waiting = steps(waiting, 2000);
    expect(waiting.ended).toBe(true);
    expect(waiting.reputation).toBeGreaterThanOrEqual(3);
    expect(advanceChallengeSession(waiting)).toBe(waiting);
    expect(waiting.diagnostics.length).toBeGreaterThan(0);
    expect(waiting.diagnostics.every((item) => item.trace.at(-1)?.tick === item.tick)).toBe(true);
  });
  it("ends finite presets when reputation reaches the shop limit", () => {
    const session = createChallengeSession({
      ...rules,
      seed: "finite-reputation",
      preset: "slow-flood",
      assignment: Array(24).fill("wait"),
      priority: null,
    });
    const closed = steps(session, 2000);
    expect(closed.ended).toBe(true);
    expect(closed.reputation).toBeGreaterThanOrEqual(3);
    expect(closed.phase).toBe("closed");
  });
  it("binds edits to the next wave and copies table inputs", () => {
    const assignment = referenceStoveTable();
    let session = createChallengeSession({ ...rules, assignment, seed: "rules" });
    assignment[0] = "wait";
    session = queueChallengeRules(session, { assignment: Array(24).fill("wait"), priority: null });
    const initialRules = session.activeRules;
    expect(steps(session, 149).activeRules).toEqual(initialRules);
    expect(steps(session, 150).wave).toBe(2);
    expect(steps(session, 151).activeRules.assignment?.every((choice) => choice === "wait")).toBe(
      true,
    );
    expect(steps(session, 151).rulesVersion).toBe(2);
  });
  it("limits rescue uses and accepts only one business choice per breather", () => {
    let session = steps(createChallengeSession({ ...rules, seed: "rescue" }), 40);
    session = rescueChallenge(session, "soothe");
    session = rescueChallenge(session, "soothe");
    expect(session.stats.rescueUses).toBe(2);
    expect(rescueChallenge(session, "soothe")).toBe(session);
    expect(chooseChallengeOffer(session, "group")).toBe(session);
    session = steps(session, 80);
    session = chooseChallengeOffer(session, "group");
    expect(session.nextGroup).toBe(true);
    expect(chooseChallengeOffer(session, "rest")).toBe(session);
  });
  it("replays seed plus business choices and rescue actions", () => {
    const options = { ...rules, seed: "replay-choices" };
    let session = steps(createChallengeSession(options), 40);
    session = rescueChallenge(session, "soothe");
    session = steps(session, 80);
    session = chooseChallengeOffer(session, "group");
    session = steps(session, 80);
    expect(replayChallengeSession(options, session.actions, session.state.tick)).toEqual(session);
  });
  it("offers one upgrade every third wave and replays its effect", () => {
    const options = { ...rules, seed: "upgrades" };
    let session = steps(createChallengeSession(options), 420);
    expect(session.wave).toBe(3);
    session = chooseChallengeUpgrade(session, "runner");
    expect(session.upgrades.runner).toBe(1);
    expect(chooseChallengeUpgrade(session, "calm")).toBe(session);
    session = steps(session, 100);
    expect(replayChallengeSession(options, session.actions, session.state.tick)).toEqual(session);
    expect(
      chooseChallengeUpgrade(createChallengeSession(options), "reserve").upgrades.reserve,
    ).toBe(0);
  });
  it("applies the calm upgrade to newly arrived non-urgent tickets at a wave boundary", () => {
    const session = createChallengeSession({ ...rules, seed: "calm-boundary" });
    const atBoundary = {
      ...session,
      wave: 3,
      state: { ...session.state, tick: 149 },
      upgrades: { ...session.upgrades, calm: 1 },
    };

    const next = advanceChallengeSession(atBoundary);
    const newTicket = next.state.tickets.find(
      (ticket) => ticket.orderId.startsWith("W4-") && !ticket.urgent,
    );

    expect(next.wave).toBe(4);
    expect(newTicket).toBeDefined();
    expect(newTicket?.patience).toBeGreaterThan(300);
  });
  it("checkpoints the bounded action log and still replays the exact current run", () => {
    const options = { ...rules, seed: "checkpoint" };
    let session = createChallengeSession(options);
    for (let index = 0; index < 270; index++) {
      session = queueChallengeRules(session, {
        assignment: referenceStoveTable(),
        priority: Array<number>(PRIORITY_TABLE_SIZE).fill(index % 5),
      });
    }
    session = steps(session, 2);
    expect(session.actions.length).toBeLessThanOrEqual(255);
    expect(session.replayCheckpoint).not.toBeNull();
    expect(replayChallengeSession(options, session, session.state.tick)).toEqual(session);
  });
  it("keeps running history and diagnosis footage bounded", () => {
    const session = steps(createChallengeSession({ ...rules, seed: "bounded" }), 1200);
    expect(session.trace.length).toBeLessThanOrEqual(60);
    expect(session.state.events.length).toBeLessThanOrEqual(100);
    expect(
      session.state.tickets.filter((ticket) => ["served", "lost"].includes(ticket.status)).length,
    ).toBeLessThanOrEqual(32);
    expect(session.diagnostics.length).toBeLessThanOrEqual(12);
    expect(session.waitHistogram.length).toBe(1024);
  });
});

it("freezes a breather until a business choice and every-third-wave upgrade are confirmed", () => {
  let session = steps(createChallengeSession({ ...rules, seed: "decision" }), 120);
  expect(session.awaitingDecision).toBe(true);
  expect(advanceChallengeSession(session)).toBe(session);
  expect(continueChallengeWave(session)).toBe(session);
  session = chooseChallengeOffer(session, "group");
  expect(canContinueChallengeWave(session)).toBe(true);
  session = continueChallengeWave(session);
  expect(advanceChallengeSession(session).state.tick).toBe(121);
  session = {
    ...session,
    wave: 3,
    phase: "breather",
    awaitingDecision: true,
    ended: false,
    reputation: 0,
    offerChosenWave: 0,
    upgradeChosenWave: 0,
  };
  expect(session.wave).toBe(3);
  session = chooseChallengeOffer(session, "rest");
  expect(canContinueChallengeWave(session)).toBe(false);
  session = chooseChallengeUpgrade(session, "calm");
  expect(canContinueChallengeWave(session)).toBe(true);
});

it("lets the owner deliver a ready plate in parallel with the automatic runner", () => {
  let session = createChallengeSession({ ...rules, seed: "parallel" });
  session = {
    ...session,
    state: {
      ...session.state,
      tickets: session.state.tickets.slice(0, 2).map((ticket, index) => ({
        ...ticket,
        arrival: 0,
        patience: 200,
        status: index === 0 ? "delivering" : "ready",
        finish: index === 0 ? 8 : null,
      })),
    },
  };
  session = rescueChallenge(session, "serve");
  expect(session.stats.rescueUses).toBe(1);
  session = advanceChallengeSession(session);
  expect(session.stats.onTime).toBe(1);
  expect(session.state.tickets[0]?.status).toBe("delivering");
  expect(session.state.tickets[1]?.status).toBe("served");
});
