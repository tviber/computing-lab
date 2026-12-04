import type { Bit } from "./graph.ts";
import type { BusDef, ImplicitSign } from "./stages.ts";

export type BusReading = {
  bus: BusDef;

  bits: (Bit | null)[];

  signBit: Bit | null;

  text: string;

  unsigned: number | null;

  signed: number | null;

  weights: number[];

  placeValue: string;
};

function pinsUnsigned(pins: string[], values: Record<string, Bit | null>): number | null {
  let sum = 0;
  for (let i = 0; i < pins.length; i += 1) {
    const bit = values[pins[i]];
    if (bit !== 0 && bit !== 1) return null;
    sum += bit * 2 ** (pins.length - 1 - i);
  }
  return sum;
}

function implicitSignBit(rule: ImplicitSign, values: Record<string, Bit | null>): Bit | null {
  if (rule.kind === "zero") return 0;
  if (rule.kind === "nonzero") {
    const bits = rule.pins.map((pin) => values[pin] ?? null);
    return bits.every((bit) => bit !== null) ? (bits.includes(1) ? 1 : 0) : null;
  }
  const left = pinsUnsigned(rule.left, values);
  const right = pinsUnsigned(rule.right, values);
  if (left === null || right === null) return null;
  return left < right ? 1 : 0;
}

export function readBus(bus: BusDef, values: Record<string, Bit | null>): BusReading {
  const n = bus.pins.length;
  const bits = bus.pins.map((pin) => values[pin] ?? null);
  const signBit = bus.implicitSign ? implicitSignBit(bus.implicitSign, values) : null;

  const weights = bus.pins.map((_, i) => {
    const weight = 2 ** (n - 1 - i);
    return bus.signed && !bus.implicitSign && i === 0 ? -weight : weight;
  });
  if (bus.implicitSign) weights.unshift(-(2 ** n));

  const text = bits.map((bit) => (bit === null ? "?" : String(bit))).join("");
  const complete = bits.every((bit) => bit !== null);

  const unsigned = complete ? pinsUnsigned(bus.pins, values) : null;
  const signed = !bus.signed
    ? null
    : bus.implicitSign
      ? unsigned !== null && signBit !== null
        ? unsigned - signBit * 2 ** n
        : null
      : complete
        ? bits.reduce<number>((sum, bit, i) => sum + (bit ?? 0) * weights[i], 0)
        : null;

  const expanded = bus.implicitSign ? [signBit, ...bits] : bits;
  const completeValue =
    unsigned !== null && expanded.every((bit) => bit !== null)
      ? bus.signed
        ? signed
        : unsigned
      : null;
  const placeValue = `${weights
    .map((weight, i) => `${weight}×${expanded[i] ?? "?"}`)
    .join(" + ")} = ${completeValue ?? "?"}`;

  return { bus, bits, signBit, text, unsigned, signed, weights, placeValue };
}

export function readBuses(buses: BusDef[], values: Record<string, Bit | null>): BusReading[] {
  return buses.map((bus) => readBus(bus, values));
}
