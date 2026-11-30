import { defineConfig } from "vitest/config";
import solid from "@solidjs/vite-plugin";
import { fileURLToPath } from "node:url";
import { resolveWorkerCount } from "./scripts/testWorkers.ts";

// Default: ceil(cores / 2) clamped to [2, 4] — 4 on an 8-core laptop.
// Override per machine, e.g. `VITEST_MAX_WORKERS=1 bun run test:run` on a
// low-memory machine. CI leaves it unset and gets the derived default.
const maxWorkers = resolveWorkerCount(process.env.VITEST_MAX_WORKERS);

/**
 * jsdom tests cannot import `node:sqlite` directly, so the jsdom project maps it
 * to a `createRequire` shim. `fileURLToPath` (not `URL.pathname`) because this
 * repo is developed on Windows too.
 */
const nodeSqliteShim = fileURLToPath(new URL("./src/test/node-sqlite.ts", import.meta.url));

export default defineConfig({
  plugins: [solid()],
  test: {
    // Two projects, because the two suites need genuinely different runtimes:
    // the app suite needs jsdom, while the server suite imports `node:sqlite`
    // and a jsdom ("client") environment cannot bundle Node built-ins — Vite 8
    // fails with `Cannot bundle Node.js built-in "node:sqlite"`. Keeping one
    // jsdom environment made 24 server suites fail to load at all.
    projects: [
      {
        extends: true,
        test: {
          name: "app",
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}"],
          setupFiles: "./src/test/setup.ts",
          env: { TZ: "Asia/Shanghai" },
          maxWorkers,
          // Two app suites import `server/` modules that pull in `node:sqlite`.
          alias: { "node:sqlite": nodeSqliteShim },
        },
      },
      {
        extends: true,
        test: {
          // Named for the runtime, not the directory: every suite that runs
          // outside the browser lives here (server API/DB, root tooling). The
          // `scripts/` glob is the same shape as Vitest's default include so a
          // new `.cjs`/`.mts` suite cannot silently fall outside it (each project
          // declares an explicit include, there is no default left to catch it).
          name: "node",
          environment: "node",
          include: ["server/**/*.test.ts", "scripts/**/*.test.?(c|m)[jt]s?(x)"],
          env: { TZ: "Asia/Shanghai" },
          maxWorkers,
        },
      },
    ],
  },
});
