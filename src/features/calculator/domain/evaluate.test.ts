import { describe, expect, it } from "vitest";
import { evaluateGraph, runCases, type JudgeCase } from "./evaluate.ts";
import { build, halfAdderGraph, fullAdderGraph, add4Graph } from "./fixtures.ts";
import type { Bit, CircuitGraph } from "./graph.ts";

function casesFor(count: number, pins: string[]): JudgeCase[] {
  return Array.from({ length: count }, (_, i) => ({
    name: String(i),
    category: i % 2 ? "odd" : "even",
    inputs: {
      A: Number(i === 31 || i === 64 || i % 7 === 3) as Bit,
      ...(i % 3 ? { B: (i % 2) as Bit } : {}),
    },
    outputs: Object.fromEntries(pins.map((pin) => [pin, (i % 2) as Bit])),
  }));
}

function compare(
  graph: CircuitGraph,
  cases: JudgeCase[],
  components: Record<string, CircuitGraph> = {},
) {
  const results = cases.map(({ name, category, inputs, outputs: expected }) => {
    const { outputs, error } = evaluateGraph(graph, inputs, components);
    const actual = error
      ? {}
      : Object.fromEntries(Object.keys(expected).map((pin) => [pin, outputs[pin] ?? null]));
    const passed = !error && Object.keys(expected).every((pin) => actual[pin] === expected[pin]);
    return { name, category, inputs, expected, actual, passed, error };
  });
  const run = runCases(graph, cases, components);
  expect(run).toEqual({
    results,
    score: results.filter((r) => r.passed).length,
    total: cases.length,
  });
  return run;
}

describe("bit-parallel calculator grading", () => {
  const gates = ["and", "or", "xor", "nand", "nor", "not", "buffer"] as const;
  const graph = build((b) => {
    const a = b.input("A");
    const other = b.input("B");
    for (const gate of gates) {
      b.output(gate, b.gate(gate, gate === "not" || gate === "buffer" ? [a] : [a, other]));
    }
    b.output("default", other);
    b.output("one", b.constant(1));
    b.output("zero", b.constant(0));
  });
  graph.nodes[1].value = 1;
  const components = {};

  it.each([0, 1, 31, 32, 33, 63, 64, 65, 97])("preserves all lane reports for %i cases", (n) => {
    const cases = casesFor(n, [...gates, "default", "one", "zero"]);
    if (n > 31) cases[31].outputs = { buffer: 1 };
    if (n > 32) cases[32].outputs = { buffer: 0, absent: 1 };
    compare(graph, cases, components);
    compare(graph, cases.reverse(), components);
  });

  it("keeps unknown lanes distinct from zero while gate and child inputs read them as zero", () => {
    const sub = build((b) => {
      b.output("Y", b.input("I"));
      b.output("empty", b.input("J"));
    });
    sub.nodes[0].value = 1;
    sub.edges.pop();
    const top = build((b) => {
      const a = b.input("A");
      const child = b.component("Sub", { I: a });
      b.output("direct", a);
      b.output("not", b.gate("not", [a]));
      b.output("child", child("Y"));
      b.output("open", child("empty"));
      b.output("default", b.component("Sub", {})("Y"));
      b.output("gone", b.component("Missing", {})("Y"));
      b.output("free", b.gate("nor", []));
    });
    const cases = casesFor(65, ["direct", "not", "child", "open", "default", "gone", "free"]);
    cases[31].inputs.A = -1 as Bit;
    const run = compare(top, cases, { Sub: sub });
    expect(run.results[31].actual).toEqual({
      direct: null,
      not: 1,
      child: 0,
      open: null,
      default: 0,
      gone: null,
      free: 1,
    });
  });

  it("matches scalar byte conversion for constants in a restored component", () => {
    const legacy = build((b) => {
      b.output("one", b.constant(257 as Bit));
      b.output("zero", b.constant(256 as Bit));
      b.output("unknown", b.constant(255 as Bit));
    });
    const top = build((b) => {
      const child = b.component("Legacy", {});
      for (const pin of ["one", "zero", "unknown"]) b.output(pin, child(pin));
    });
    const run = compare(top, casesFor(33, ["one", "zero", "unknown"]), { Legacy: legacy });
    expect(run.results[32].actual).toEqual({ one: 1, zero: 0, unknown: null });
  });

  it("keeps first component bindings but last public output and wire drivers", () => {
    const sub = build((b) => {
      b.output("Y", b.input("A"));
      b.output("Y", b.constant(0));
    });
    const top = build((b) => {
      b.output("Y", b.component("Sub", { A: b.input("A") })("Y"));
      b.output("Z", b.constant(0));
    });
    top.edges.push({ ...top.edges[1], id: "extra", to: top.edges[2].to });
    const cases = casesFor(65, ["Y", "Z"]);
    compare(top, cases, { Sub: sub });
    compare(sub, cases, {});
  });

  it("grades nested components with independent sibling buffers", () => {
    const cases = casesFor(67, ["S0", "S1", "S2", "S3", "Cout"]);
    for (const [i, tc] of cases.entries()) {
      for (let p = 0; p < 4; p++) {
        tc.inputs["A" + p] = ((i >> p) & 1) as Bit;
        tc.inputs["B" + p] = ((i >> (p + 2)) & 1) as Bit;
      }
    }
    compare(add4Graph(), cases, { HalfAdder: halfAdderGraph(), FullAdder: fullAdderGraph() });
  });

  it("retains per-case settling and cycle errors, including feedback inside components", () => {
    const loop = build((b) => {
      const a = b.input("A");
      const x = b.gate("xor", [a]);
      const [node] = x.split("#");
      b.graph().edges.push({ id: "loop", from: { node, port: "out" }, to: { node, port: "in1" } });
      b.output("Y", x);
    });
    const outer = build((b) => b.output("Y", b.component("Loop", { A: b.input("A") })("Y")));
    const cases = casesFor(65, ["Y"]);
    for (const circuit of [loop, outer]) {
      const { results } = compare(circuit, cases, { Loop: loop });
      expect(results[0].actual).toEqual({ Y: 0 });
      expect(results[31].error?.kind).toBe("cycle");
    }
  });

  it("reports the same depth error for every recursive case", () => {
    const recursive = build((b) => b.output("Y", b.component("Self", {})("Y")));
    const { results } = compare(recursive, casesFor(33, ["Y"]), { Self: recursive });
    expect(results.every((result) => result.error?.kind === "depth")).toBe(true);
  });
});
