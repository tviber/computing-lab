import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BUNDLE_BUDGETS,
  CLASSROOM_ENTRY_GZIP_BYTES,
  buildBundleReport,
  budgetsForDist,
  collectStaticClosure,
  evaluateBundleReport,
  findEntryKey,
  findRouteKeys,
} from "./check-bundle-budget.mjs";

describe("bundle budget checks", () => {
  it("uses the classroom entry budget only for classroom output", () => {
    expect(budgetsForDist("dist").entryGzipBytes).toBe(BUNDLE_BUDGETS.entryGzipBytes);
    expect(budgetsForDist("dist-classroom").entryGzipBytes).toBe(CLASSROOM_ENTRY_GZIP_BYTES);
  });

  it("records an entry budget failure with an artificially small limit", () => {
    const report = {
      entry: { gzip: 2, raw: 3, files: ["assets/index.js"] },
      routes: [],
      assets: [],
      missingRouteBudgets: [],
      missingAssets: [],
      vendor: { bytes: 1, files: 1 },
    };
    const budgets = {
      ...BUNDLE_BUDGETS,
      entryGzipBytes: 1,
      routeGzipBytes: {},
      assetGzipBytes: {},
    };
    expect(evaluateBundleReport(report, budgets)).toContain("entry JS: 2 B gzip > 1 B budget");
  });

  it("finds the Vite entry and all seven lab route keys", () => {
    const manifest = {
      "index.html": { file: "assets/index.js", isEntry: true },
      ...Object.fromEntries(
        [
          ["calculator", "CalculatorLabPage"],
          ["color-quantization", "ColorQuantizationLabPage"],
          ["decoding", "DecodingLabPage"],
          ["image-sampling", "ImageSamplingLabPage"],
          ["logistic-regression", "LogisticRegressionLabPage"],
          ["lunch-shift", "LunchShiftLabPage"],
          ["stats-foundations", "StatsFoundationsLabPage"],
        ].map(([labId, component]) => [
          `src/features/${labId}/ui/${component}.tsx`,
          { file: `assets/${labId}.js`, isDynamicEntry: true },
        ]),
      ),
    };
    expect(findEntryKey(manifest)).toBe("index.html");
    expect([...findRouteKeys(manifest).keys()]).toHaveLength(7);
    expect(
      collectStaticClosure(manifest, "src/features/calculator/ui/CalculatorLabPage.tsx"),
    ).toEqual(new Set(["src/features/calculator/ui/CalculatorLabPage.tsx"]));
  });

  it("recognizes the current PythonEditor chunk name", () => {
    const directory = mkdtempSync(join(tmpdir(), "computing-lab-bundle-"));
    try {
      mkdirSync(join(directory, "assets"));
      mkdirSync(join(directory, ".vite"));
      writeFileSync(join(directory, "assets", "index.js"), "entry");
      writeFileSync(join(directory, "assets", "PythonEditor-hash.js"), "python runtime");
      writeFileSync(
        join(directory, ".vite", "manifest.json"),
        JSON.stringify({
          "index.html": { file: "assets/index.js", isEntry: true },
          "src/shared/ui/PythonEditor.tsx": { file: "assets/PythonEditor-hash.js" },
        }),
      );
      const report = buildBundleReport(directory);
      expect(report.missingAssets).not.toContain("python-code");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("budgets the heaviest chunk when the shared runtime is emitted under several names", () => {
    // A build can ship a small `PythonEditor` entry next to the big
    // `createWorkerClient` chunk. Picking whichever the manifest lists first
    // would let the python-code budget guard a few kilobytes instead of the
    // real runtime, so the report must always measure the largest match.
    const directory = mkdtempSync(join(tmpdir(), "computing-lab-bundle-"));
    try {
      mkdirSync(join(directory, "assets"));
      mkdirSync(join(directory, ".vite"));
      writeFileSync(join(directory, "assets", "index.js"), "entry");
      writeFileSync(join(directory, "assets", "PythonEditor-hash.js"), "small runtime");
      writeFileSync(
        join(directory, "assets", "createWorkerClient-hash.js"),
        "worker client payload ".repeat(400),
      );
      writeFileSync(
        join(directory, ".vite", "manifest.json"),
        JSON.stringify({
          "index.html": { file: "assets/index.js", isEntry: true },
          "src/shared/ui/PythonEditor.tsx": { file: "assets/PythonEditor-hash.js" },
          "src/shared/ui/createWorkerClient.ts": {
            file: "assets/createWorkerClient-hash.js",
          },
        }),
      );
      const report = buildBundleReport(directory);
      const runtime = report.assets.find((asset) => asset.id === "python-code");
      expect(runtime?.file).toBe("assets/createWorkerClient-hash.js");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
