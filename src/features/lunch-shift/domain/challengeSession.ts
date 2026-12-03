import {
  advanceRush,
  appendRushOrders,
  automateRush,
  createExtendedRushState,
  rushDeadline,
  trimRushHistory,
  type RushState,
  type RushTicket,
} from "./rushGame.ts";
import { checkPriorityTable } from "./priority.ts";
import { checkStoveTable, type StoveChoice } from "./stove.ts";
import {
  generateWave,
  normalizeWaveSeed,
  REPUTATION_LIMIT,
  WAVE_TICKS,
  type WavePreset,
} from "./waveGenerator.ts";

export const CHALLENGE_PRELUDE_TICKS = 30;
export const CHALLENGE_BURST_END = 120;
const TRACE_TICKS = 60;
const FINITE_CLEAR_TICK = 680;
export type ChallengePhase = "prelude" | "burst" | "breather" | "closed";
export type ChallengeRules = {
  assignment: readonly StoveChoice[] | null;
  priority: readonly number[] | null;
};
export type ChallengeFailureCounts = Record<ChallengeDiagnostic["kind"], number>;
export type ChallengeUpgrade = "runner" | "reserve" | "calm";
export type ChallengeAction =
  | { at: number; type: "rescue"; kind: "serve" | "soothe" }
  | { at: number; type: "offer"; choice: "group" | "rest" }
  | { at: number; type: "rules"; rules: ChallengeRules }
  | { at: number; type: "upgrade"; upgrade: ChallengeUpgrade }
  | { at: number; type: "continue" };
export type ChallengeStats = {
  elapsedTicks: number;
  completedWaves: number;
  onTime: number;
  delivered: number;
  late: number;
  lost: number;
  throughput: number;
  maxQueue: number;
  p95WaitTicks: number;
  rescueUses: number;
  bonusScore: number;
};
export type ChallengeDiagnostic = {
  id: number;
  tick: number;
  wave: number;
  ticketId: number;
  orderId: string;
  kind: "starvation" | "stove-block" | "delivery";
  message: string;
  /** Bounded pre-failure footage, including the actual failing state. */
  trace: readonly RushState[];
};
export type ChallengeCheckpoint = Omit<ChallengeSession, "actions" | "replayCheckpoint">;
export type ChallengeSession = {
  seed: string;
  preset: WavePreset;
  state: RushState;
  wave: number;
  phase: ChallengePhase;
  phaseTicksLeft: number;
  reputation: number;
  ended: boolean;
  awaitingDecision: boolean;
  failureCounts: ChallengeFailureCounts;
  activeRules: ChallengeRules;
  pendingRules: ChallengeRules | null;
  rulesVersion: number;
  actions: readonly ChallengeAction[];
  replayCheckpoint: ChallengeCheckpoint | null;
  offerChosenWave: number;
  nextGroup: boolean;
  activeGroup: boolean;
  upgrades: Record<ChallengeUpgrade, number>;
  upgradeChosenWave: number;
  stats: ChallengeStats;
  diagnostics: readonly ChallengeDiagnostic[];
  trace: readonly RushState[];
  /** Fixed-size exact histogram of observed end-to-end wait in ticks. */
  waitHistogram: readonly number[];
};

function recordAction(session: ChallengeSession, action: ChallengeAction): ChallengeSession {
  if (session.actions.length < 255) return { ...session, actions: [...session.actions, action] };
  const { actions: _actions, replayCheckpoint: _checkpoint, ...checkpoint } = session;
  void _actions;
  void _checkpoint;
  return {
    ...session,
    replayCheckpoint: checkpoint,
    actions: [action],
  };
}
function snapshotRules(rules: ChallengeRules): ChallengeRules {
  return {
    assignment: rules.assignment ? checkStoveTable([...rules.assignment]).table : null,
    priority: rules.priority ? checkPriorityTable([...rules.priority]).table : null,
  };
}
function phaseAt(tick: number): { phase: ChallengePhase; phaseTicksLeft: number } {
  const offset = tick % WAVE_TICKS;
  if (offset < CHALLENGE_PRELUDE_TICKS)
    return { phase: "prelude", phaseTicksLeft: CHALLENGE_PRELUDE_TICKS - offset };
  if (offset < CHALLENGE_BURST_END)
    return { phase: "burst", phaseTicksLeft: CHALLENGE_BURST_END - offset };
  return { phase: "breather", phaseTicksLeft: WAVE_TICKS - offset };
}
function waveOrders(session: Pick<ChallengeSession, "preset" | "seed">, wave: number) {
  if (session.preset !== "endless-rush")
    return wave === 1
      ? generateWave(session.preset, session.seed).map((order) => ({
          ...order,
          arrival: order.arrival + CHALLENGE_PRELUDE_TICKS,
        }))
      : [];
  const start = (wave - 1) * WAVE_TICKS;
  return generateWave("endless-rush", session.seed, wave).map((order) => ({
    ...order,
    // Pack arrivals into the advertised burst, reserving clear prelude and recovery windows.
    arrival:
      start +
      CHALLENGE_PRELUDE_TICKS +
      Math.floor(
        ((order.arrival - start) * (CHALLENGE_BURST_END - CHALLENGE_PRELUDE_TICKS)) / WAVE_TICKS,
      ),
  }));
}

export function createChallengeSession(
  options: ChallengeRules & { seed: string; preset?: WavePreset },
): ChallengeSession {
  const seed = normalizeWaveSeed(options.seed);
  const preset = options.preset ?? "endless-rush";
  const state = appendRushOrders(createExtendedRushState(), waveOrders({ seed, preset }, 1));
  return {
    seed,
    preset,
    state,
    wave: 1,
    ...phaseAt(0),
    reputation: 0,
    ended: false,
    awaitingDecision: false,
    failureCounts: { starvation: 0, "stove-block": 0, delivery: 0 },
    activeRules: snapshotRules(options),
    pendingRules: null,
    rulesVersion: 1,
    actions: [],
    replayCheckpoint: null,
    offerChosenWave: 0,
    nextGroup: false,
    activeGroup: false,
    upgrades: { runner: 0, reserve: 0, calm: 0 },
    upgradeChosenWave: 0,
    stats: {
      elapsedTicks: 0,
      completedWaves: 0,
      onTime: 0,
      delivered: 0,
      late: 0,
      lost: 0,
      throughput: 0,
      maxQueue: 0,
      p95WaitTicks: 0,
      rescueUses: 0,
      bonusScore: 0,
    },
    diagnostics: [],
    trace: [state],
    waitHistogram: Array<number>(1024).fill(0),
  };
}

/** Edits are queued; a running wave always keeps its original rule snapshot. */
export function queueChallengeRules(
  session: ChallengeSession,
  rules: ChallengeRules,
): ChallengeSession {
  if (session.ended) return session;
  const snapshot = snapshotRules(rules);
  return recordAction(
    { ...session, pendingRules: snapshot },
    {
      at: session.state.tick,
      type: "rules",
      rules: snapshot,
    },
  );
}
function diagnosticFor(
  ticket: RushTicket,
  state: RushState,
  wave: number,
  trace: readonly RushState[],
): ChallengeDiagnostic {
  const kind =
    ticket.blockedAtArrival !== null
      ? "stove-block"
      : ticket.status === "lost"
        ? "starvation"
        : "delivery";
  const reason =
    kind === "stove-block"
      ? "到店时双灶被慢菜占住，加急单没赶上。检查 assign_stove 是否留住 B 灶。"
      : kind === "starvation"
        ? `${ticket.urgent ? "加急" : "普通"}单排队超时；检查 priority 是否照顾等得久的订单。`
        : "菜送晚了；检查排单是否留足烹饪和跑堂时间。";
  return {
    id: state.eventId,
    tick: state.tick,
    wave,
    ticketId: ticket.id,
    orderId: ticket.orderId,
    kind,
    message: `第 ${wave} 波 · ${ticket.orderId}：${reason}`,
    trace,
  };
}
function percentile(histogram: readonly number[]): number {
  const count = histogram.reduce((sum, value) => sum + value, 0);
  const target = Math.ceil(count * 0.95);
  if (target === 0) return 0;
  let cumulative = 0;
  return histogram.findIndex((value) => {
    cumulative += value;
    return cumulative >= target;
  });
}

function beginWaveAtBoundary(session: ChallengeSession): ChallengeSession {
  let working = session;
  if (
    !session.ended &&
    session.preset === "endless-rush" &&
    session.state.tick > 0 &&
    session.state.tick % WAVE_TICKS === 0
  ) {
    const wave = session.wave + 1;
    working = {
      ...session,
      wave,
      nextGroup: false,
      activeGroup: session.nextGroup,
      activeRules: session.pendingRules ?? session.activeRules,
      pendingRules: null,
      rulesVersion: session.rulesVersion + Number(session.pendingRules !== null),
      state: appendRushOrders(session.state, [
        ...waveOrders(session, wave),
        ...(session.nextGroup
          ? [0, 1].map((index) => ({
              id: `G${wave}-${index}`,
              trueDish: "牛肉面",
              request: "团购牛肉面，正常做。",
              arrival: session.state.tick + CHALLENGE_PRELUDE_TICKS + index * 6,
              urgent: false,
            }))
          : []),
      ]),
    };
    if (working.upgrades.calm > 0) {
      const existing = new Set(session.state.tickets.map((ticket) => ticket.id));
      working = {
        ...working,
        state: {
          ...working.state,
          tickets: working.state.tickets.map((ticket) =>
            !existing.has(ticket.id) && !ticket.urgent
              ? { ...ticket, patience: ticket.patience + working.upgrades.calm * 20 }
              : ticket,
          ),
        },
      };
    }
  }
  return working;
}

/** Exactly one 100ms simulation step. Endless sessions have no elapsed-time cutoff. */
export function advanceChallengeSession(session: ChallengeSession): ChallengeSession {
  if (session.ended || session.awaitingDecision) return session;
  const working = session;
  const before = working.state;
  let automated = automateRush(
    before,
    { intake: "auto", kitchen: "priority", delivery: "auto" },
    working.activeRules.priority,
    working.activeRules.assignment,
  );
  if (working.upgrades.runner > 0) {
    automated = {
      ...automated,
      tickets: automated.tickets.map((ticket) => {
        const previous = before.tickets.find((item) => item.id === ticket.id);
        return ticket.status === "delivering" && previous?.status !== "delivering"
          ? {
              ...ticket,
              finish: Math.max(
                before.tick + 1,
                (ticket.finish ?? before.tick + 8) - working.upgrades.runner * 2,
              ),
            }
          : ticket;
      }),
    };
  }
  const state = advanceRush(automated, { type: "step" });
  const trace = [...working.trace, state].slice(-TRACE_TICKS);
  const stats = { ...working.stats, elapsedTicks: state.tick };
  const waitHistogram = [...working.waitHistogram];
  let reputation = working.reputation;
  let diagnostics = [...working.diagnostics];
  const failureCounts = { ...working.failureCounts };
  for (const ticket of state.tickets) {
    const previous = before.tickets.find((item) => item.id === ticket.id);
    if (
      !previous ||
      previous.status === ticket.status ||
      !["lost", "served"].includes(ticket.status)
    )
      continue;
    const wait = (ticket.deliveredAt ?? state.tick) - ticket.arrival;
    waitHistogram[Math.max(0, Math.min(waitHistogram.length - 1, wait))]++;
    if (ticket.status === "lost") stats.lost++;
    else {
      stats.delivered++;
      if (ticket.onTime) {
        stats.onTime++;
        if (ticket.orderId.startsWith("G")) stats.bonusScore += 100;
      } else stats.late++;
    }
    if (ticket.status === "lost" || !ticket.onTime) {
      reputation++;
      const issue = diagnosticFor(ticket, state, working.wave, trace);
      failureCounts[issue.kind]++;
      diagnostics = [...diagnostics, issue].slice(-12);
    }
  }
  stats.completedWaves =
    working.preset === "endless-rush" ? Math.floor(state.tick / WAVE_TICKS) : 0;
  stats.throughput = (stats.delivered * 600) / Math.max(1, state.tick);
  stats.maxQueue = Math.max(
    stats.maxQueue,
    state.tickets.filter((ticket) => ticket.status === "queued").length,
  );
  stats.p95WaitTicks = percentile(waitHistogram);
  const finiteComplete =
    working.preset !== "endless-rush" &&
    (state.tick >= FINITE_CLEAR_TICK ||
      state.tickets.every((ticket) => ticket.status === "served" || ticket.status === "lost"));
  const ended =
    working.preset === "endless-rush"
      ? reputation >= REPUTATION_LIMIT
      : reputation >= REPUTATION_LIMIT || finiteComplete;
  return beginWaveAtBoundary({
    ...working,
    state: trimRushHistory(state),
    ...phaseAt(state.tick),
    phase: ended ? "closed" : phaseAt(state.tick).phase,
    reputation,
    ended,
    awaitingDecision:
      !ended &&
      working.preset === "endless-rush" &&
      working.phase !== "breather" &&
      phaseAt(state.tick).phase === "breather",
    failureCounts,
    stats,
    diagnostics,
    trace,
    waitHistogram,
  });
}

/** Explain the currently most endangered order without scanning archived history. */
export function challengeWarning(session: ChallengeSession): string | null {
  const ticket = session.state.tickets
    .filter((item) => item.status === "queued")
    .sort((a, b) => rushDeadline(a) - rushDeadline(b))[0];
  if (!ticket || rushDeadline(ticket) - session.state.tick > ticket.patience * 0.25) return null;
  return `${ticket.orderId} ${ticket.urgent ? "加急" : "普通"}单快等不及了；排队 ${(session.state.tick - ticket.arrival) / 10} 秒。`;
}

/** Challenge-only intervention. It never mutates the classroom scoring contract. */
export function rescueChallenge(
  session: ChallengeSession,
  kind: "serve" | "soothe",
): ChallengeSession {
  if (session.ended || session.stats.rescueUses >= 2 + session.upgrades.reserve) return session;
  let state = session.state;
  if (kind === "serve") {
    const ready = state.tickets
      .filter((ticket) => ticket.status === "ready")
      .sort((a, b) => rushDeadline(a) - rushDeadline(b))[0];
    if (!ready) return session;
    state = {
      ...state,
      tickets: state.tickets.map((ticket) =>
        ticket.id === ready.id
          ? { ...ticket, status: "delivering", finish: state.tick + 1 }
          : ticket,
      ),
    };
  } else {
    const danger = state.tickets
      .filter((ticket) => ["queued", "cooking", "ready", "delivering"].includes(ticket.status))
      .sort((a, b) => rushDeadline(a) - rushDeadline(b))[0];
    if (!danger) return session;
    state = {
      ...state,
      tickets: state.tickets.map((ticket) =>
        ticket.id === danger.id ? { ...ticket, patience: ticket.patience + 50 } : ticket,
      ),
    };
  }
  return recordAction(
    {
      ...session,
      state,
      stats: { ...session.stats, rescueUses: session.stats.rescueUses + 1 },
    },
    { at: state.tick, type: "rescue", kind },
  );
}

/** One deliberate business choice per breather; the next wave remains deterministic. */
export function chooseChallengeOffer(
  session: ChallengeSession,
  choice: "group" | "rest",
): ChallengeSession {
  if (session.ended || !session.awaitingDecision || session.offerChosenWave === session.wave)
    return session;
  return recordAction(
    {
      ...session,
      offerChosenWave: session.wave,
      nextGroup: choice === "group",
      reputation: choice === "rest" ? Math.max(0, session.reputation - 1) : session.reputation,
    },
    { at: session.state.tick, type: "offer", choice },
  );
}

/** Deterministic action-log replay for comparisons and regression tests. Recorded
 * timestamps are domain ticks, never wall-clock times. */
export function replayChallengeSession(
  options: ChallengeRules & { seed: string; preset?: WavePreset },
  actions: readonly ChallengeAction[] | ChallengeSession,
  untilTick: number,
): ChallengeSession {
  const source = Array.isArray(actions) ? null : (actions as ChallengeSession);
  let session = createChallengeSession(options);
  if (source?.replayCheckpoint) {
    session = { ...source.replayCheckpoint, actions: [], replayCheckpoint: null };
  }
  const ordered = [...(source ? source.actions : (actions as readonly ChallengeAction[]))].sort(
    (a, b) => a.at - b.at,
  );
  let cursor = 0;
  const end = Number.isFinite(untilTick) ? Math.max(0, Math.trunc(untilTick)) : 0;
  while (session.state.tick < end && !session.ended) {
    while (cursor < ordered.length && ordered[cursor]!.at <= session.state.tick) {
      const action = ordered[cursor++]!;
      if (action.type === "rules") session = queueChallengeRules(session, action.rules);
      else if (action.type === "rescue") session = rescueChallenge(session, action.kind);
      else if (action.type === "offer") session = chooseChallengeOffer(session, action.choice);
      else if (action.type === "upgrade") session = chooseChallengeUpgrade(session, action.upgrade);
      else session = continueChallengeWave(session);
    }
    const after = advanceChallengeSession(session);
    if (after === session) break;
    session = after;
  }
  return source ? { ...session, replayCheckpoint: source.replayCheckpoint } : session;
}

/** Every third wave offers one mutually exclusive permanent kitchen upgrade. */
export function chooseChallengeUpgrade(
  session: ChallengeSession,
  upgrade: ChallengeUpgrade,
): ChallengeSession {
  if (
    session.ended ||
    !session.awaitingDecision ||
    session.wave % 3 !== 0 ||
    session.upgradeChosenWave === session.wave
  )
    return session;
  return recordAction(
    {
      ...session,
      upgradeChosenWave: session.wave,
      upgrades: { ...session.upgrades, [upgrade]: session.upgrades[upgrade] + 1 },
    },
    { at: session.state.tick, type: "upgrade", upgrade },
  );
}

/** Decisions happen on a frozen domain tick, so reading never spends patience. */
export function canContinueChallengeWave(session: ChallengeSession): boolean {
  return (
    session.awaitingDecision &&
    !session.ended &&
    session.offerChosenWave === session.wave &&
    (session.wave % 3 !== 0 || session.upgradeChosenWave === session.wave)
  );
}
export function continueChallengeWave(session: ChallengeSession): ChallengeSession {
  if (!canContinueChallengeWave(session)) return session;
  return recordAction(
    { ...session, awaitingDecision: false },
    {
      at: session.state.tick,
      type: "continue",
    },
  );
}
