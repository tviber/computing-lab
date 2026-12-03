import { describe, expect, it } from "vitest";
import {
  checkDeliveryPairTable,
  checkDeliveryTable,
  DELIVERY_CASES,
  DELIVERY_PAIR_CASES,
  deliveryTrip,
  evaluateDelivery,
  pickDelivery,
  pickDeliveryPair,
} from "./delivery.ts";

const singles = () => DELIVERY_CASES.map(({ readyOrders }) => pickDelivery(readyOrders));
const pairs = () => DELIVERY_PAIR_CASES.map(({ readyOrders }) => pickDeliveryPair(readyOrders));

describe("delivery dispatch", () => {
  it("chooses EDF among reachable orders with urgent, near and stable ties", () => {
    expect(singles()).toEqual(["B", "C", "A", "C", "B", "A", null, null]);
  });

  it("keeps the EDF first stop and only batches nearby orders reachable on the chosen route", () => {
    expect(pairs()).toEqual([["B", "C"], ["B", "C"], ["A", "B"], ["A"], ["A", "C"], ["A"], [], []]);
  });

  it("replays FIFO missing the urgent order, while batching serves two before their deadlines", () => {
    const orders = DELIVERY_CASES[0]!.readyOrders;
    expect(deliveryTrip(orders, ["A"])).toEqual({
      stops: [{ id: "A", at: 1, onTime: true }],
      returnAt: 2,
      expires: ["B"],
    });
    expect(deliveryTrip(orders, ["B", "C"])).toEqual({
      stops: [
        { id: "B", at: 0.8, onTime: true },
        { id: "C", at: 1.4, onTime: true },
      ],
      returnAt: 2.8,
      expires: [],
    });
  });

  it("counts exact deadline arrival as late even after a floating-point detour", () => {
    const { readyOrders } = DELIVERY_PAIR_CASES[1]!;
    expect(deliveryTrip(readyOrders, ["B", "A"]).stops).toEqual([
      { id: "B", at: 1.6, onTime: true },
      { id: "A", at: 2.4, onTime: false },
    ]);
  });

  it("rejects malformed results, missing cases, out-of-scenario IDs and duplicate stops", () => {
    expect(checkDeliveryTable([]).table).toBeNull();
    expect(checkDeliveryTable([{}, ...singles().slice(1)]).table).toBeNull();
    expect(checkDeliveryTable(["X", ...singles().slice(1)]).table).toBeNull();
    expect(checkDeliveryTable(singles()).table).toEqual(singles());
    expect(checkDeliveryPairTable([["A", "A"], ...pairs().slice(1)]).table).toBeNull();
    expect(checkDeliveryPairTable([["A", "B", "C"], ...pairs().slice(1)]).table).toBeNull();
    expect(checkDeliveryPairTable([null, ...pairs().slice(1)]).table).toBeNull();
    expect(checkDeliveryPairTable(pairs()).table).toEqual(pairs());
  });

  it("records optional pair accuracy separately and checks the order of the stops", () => {
    expect(evaluateDelivery(singles(), null)).toMatchObject({
      passed: true,
      score: 8,
      pairPassed: false,
      pairScore: null,
    });
    const badPair = [["C", "B"], ...pairs().slice(1)];
    const summary = evaluateDelivery(singles(), badPair);
    expect(summary.passed).toBe(true);
    expect(summary.pairPassed).toBe(false);
    expect(summary.pairScore).toBe(7);
    expect(summary.pairRows[0]).toMatchObject({ picked: ["C", "B"], answer: ["B", "C"] });
    expect(evaluateDelivery(singles(), pairs()).pairPassed).toBe(true);
  });
});
