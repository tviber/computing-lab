// node scripts/benchmark-calculator.mjs /path/to/unchanged-staging-worktree
import { deepStrictEqual } from "node:assert";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runCases } from "../src/features/calculator/domain/evaluate.ts";
import {
  halfAdderGraph,
  fullAdderGraph,
  add4Graph,
  neg4Graph,
  sub4Graph,
  mul4Graph,
  calculatorGraph,
} from "../src/features/calculator/domain/fixtures.ts";
import { hiddenTestsFor } from "../server/judge/testcases.ts";

const root = process.argv[2];
if (!root) throw new Error("Pass the path to the baseline checkout");
const baseline = await import(
  pathToFileURL(resolve(root, "src/features/calculator/domain/evaluate.ts")).href
);
const components = {
  HalfAdder: halfAdderGraph(),
  FullAdder: fullAdderGraph(),
  Add4: add4Graph(),
  Neg4: neg4Graph(),
  Sub4: sub4Graph(),
  Mul4: mul4Graph(),
};

function sample(run, repeats) {
  const start = performance.now();
  for (let i = 0; i < repeats; i++) run();
  return (performance.now() - start) / repeats;
}

for (const [stage, graph] of [
  [4, add4Graph()],
  [5, neg4Graph()],
  [6, sub4Graph()],
  [7, mul4Graph()],
  [8, calculatorGraph()],
]) {
  const cases = hiddenTestsFor(stage);
  for (const cold of [false, true]) {
    // The server builds a new component dictionary on each submission;
    // the other mode reuses a compiled graph and warm scalar memo tables.
    const run = (evaluate) => () => evaluate(graph, cases, cold ? { ...components } : components);
    const before = run(baseline.runCases);
    const after = run(runCases);
    deepStrictEqual(after(), before());
    const repeats = stage === 8 ? 10 : 50;
    const samples = [[], []];
    for (let i = 0; i < 12; i++) {
      for (const index of i % 2 ? [0, 1] : [1, 0]) {
        const ms = sample(index ? after : before, repeats);
        if (i >= 3) samples[index].push(ms);
      }
    }
    const [oldMs, newMs] = samples.map((values) => values.sort((a, b) => a - b)[4]);
    console.log(
      `stage ${stage} (${cases.length}, ${cold ? "compile" : "warm"}): ${oldMs.toFixed(3)} → ${newMs.toFixed(3)} ms (${(oldMs / newMs).toFixed(2)}×)`,
    );
  }
}
