import { DISHES } from "./contracts.ts";
import type { AiResultRow } from "./aiIntake.ts";
import type { LunchRushOrder } from "./protocol.ts";
import type { RushMatchScore, RushOrderSeed } from "./rushGame.ts";
import { INTAKE_FIXTURES, QUEUE_FIXTURES, type FixtureOrder } from "./scenarios.ts";

export type RushIntakeObservation = {
  predictedDish: string;
  matchScores: readonly RushMatchScore[];
  similarity: number;
  margin: number;
  needsConfirm: boolean;
};

export const PRACTICE_RUSH_ARRIVALS = [0, 50, 105, 160, 215, 265, 310, 345, 380, 415, 450, 480];

function cookTicks(dish: string): number {
  return dish === "牛肉面" ? 66 : dish === "鸡腿饭" ? 49 : 36;
}

function fallbackMatches(dish: string): RushMatchScore[] {
  return DISHES.map((candidate) => ({
    dish: candidate,
    score: candidate === dish ? 1 : candidate === DISHES[0] ? 0.24 : 0.16,
  }));
}

function seedsFromFixtures(
  fixtures: readonly FixtureOrder[],
  prefix: string,
  observations?: ReadonlyMap<string, RushIntakeObservation>,
): RushOrderSeed[] {
  return fixtures.map((fixture, index) => {
    const id = `${prefix}${String(index + 1).padStart(2, "0")}`;
    const trueDish = fixture.expected?.item ?? DISHES[index % DISHES.length]!;
    const observation = observations?.get(id);
    const predictedDish = observation?.predictedDish ?? trueDish;
    return {
      id,
      request: fixture.request,
      trueDish,
      predictedDish,
      arrival: PRACTICE_RUSH_ARRIVALS[index] ?? index * 40,
      urgent: fixture.expected?.urgent ?? false,
      cook: cookTicks(trueDish),
      matchScores: observation?.matchScores ?? fallbackMatches(predictedDish),
      similarity: observation?.similarity ?? 1,
      margin: observation?.margin ?? 0.8,
      needsConfirm: observation?.needsConfirm ?? false,
    };
  });
}

export function intakeRushSeeds(
  observations?: ReadonlyMap<string, RushIntakeObservation>,
): RushOrderSeed[] {
  return seedsFromFixtures(INTAKE_FIXTURES, "P", observations);
}

/**
 * Stage 3 starts from the stage-2 intake artefact: the same twelve
 * customers stay on stage, while the AI front desk keeps the confirmations
 * the student's need_confirm rule already requested. This keeps the front
 * desk automatic across the two lessons instead of silently swapping in a
 * fresh order set.
 */
export function intakeRushSeedsFromResults(
  results: readonly AiResultRow[] | null | undefined,
): RushOrderSeed[] {
  const byId = new Map((results ?? []).map((row) => [row.id, row]));
  return INTAKE_FIXTURES.map((fixture, index) => {
    const id = `P${String(index + 1).padStart(2, "0")}`;
    const row = byId.get(id);
    const trueDish = fixture.expected?.item ?? DISHES[index % DISHES.length]!;
    const predictedDish = row?.ticket.item ?? trueDish;
    const needsConfirm = row?.confirmed ?? false;
    return {
      id,
      request: fixture.request,
      trueDish,
      predictedDish,
      arrival: PRACTICE_RUSH_ARRIVALS[index] ?? index * 40,
      urgent: fixture.expected?.urgent ?? false,
      cook: cookTicks(trueDish),
      matchScores: fallbackMatches(predictedDish),
      similarity: needsConfirm ? 0.58 : 1,
      margin: needsConfirm ? 0.04 : 0.8,
      needsConfirm,
    };
  });
}

export function rushSeedsFromResolvedOrders(
  orders: readonly { id: string; request: string; trueDish: string; urgent: boolean }[],
  results: readonly AiResultRow[] | null | undefined,
): RushOrderSeed[] {
  const byId = new Map((results ?? []).map((row) => [row.id, row]));
  return orders.map((order, index) => {
    const row = byId.get(order.id);
    const predictedDish = row?.ticket.item ?? order.trueDish;
    const needsConfirm = row?.confirmed ?? false;
    return {
      id: order.id,
      request: order.request,
      trueDish: order.trueDish,
      predictedDish,
      arrival: PRACTICE_RUSH_ARRIVALS[index] ?? index * 40,
      urgent: row?.ticket.urgent ?? order.urgent,
      cook: cookTicks(order.trueDish),
      matchScores: fallbackMatches(predictedDish),
      similarity: needsConfirm ? 0.58 : 1,
      margin: needsConfirm ? 0.04 : 0.8,
      needsConfirm,
    };
  });
}

export function queueRushSeeds(): RushOrderSeed[] {
  return seedsFromFixtures(QUEUE_FIXTURES, "Q");
}

export function finalRushSeeds(
  orders: readonly LunchRushOrder[],
  observations?: ReadonlyMap<string, RushIntakeObservation>,
): RushOrderSeed[] {
  return orders.map((order, index) => {
    const observation = observations?.get(order.id);
    const predictedDish = observation?.predictedDish ?? order.trueDish;
    return {
      id: order.id,
      request: order.request,
      trueDish: order.trueDish,
      predictedDish,
      arrival: PRACTICE_RUSH_ARRIVALS[index] ?? index * 40,
      urgent: order.urgent,
      cook: cookTicks(order.trueDish),
      matchScores: observation?.matchScores ?? fallbackMatches(predictedDish),
      similarity: observation?.similarity ?? 1,
      margin: observation?.margin ?? 0.8,
      needsConfirm: observation?.needsConfirm ?? false,
    };
  });
}

/**
 * Stage 5 can be reopened after a reload. The stage-4 draft keeps the
 * AI tickets + confirm verdicts, so the dinner rush still starts from the
 * exact front desk the student built even when the in-memory BGE
 * observations are gone.
 */
export function finalRushSeedsFromResults(
  orders: readonly LunchRushOrder[],
  results: readonly AiResultRow[] | null | undefined,
): RushOrderSeed[] {
  return rushSeedsFromResolvedOrders(orders, results);
}
