import { defineConfig } from "vitest/config";
import solid from "@solidjs/vite-plugin";
import { fileURLToPath } from "node:url";

/**
 * jsdom tests cannot import `node:sqlite` directly, so the jsdom project maps it
 * to a `createRequire` shim. `fileURLToPath` (not `URL.pathname`) because this
 * repo is developed on Windows too.
 */
const nodeSqliteShim = fileURLToPath(new URL("./src/test/node-sqlite.ts", import.meta.url));

export default defineConfig({
  plugins: [solid()],
  test: {
    // Three projects, because the suites need genuinely different runtimes:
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
          exclude: [
            "src/features/**/domain/**/*.test.ts",
            "src/features/**/lesson/**/*.test.ts",
            "src/app/lint-constraints.test.ts",
          ],
          setupFiles: "./src/test/setup.ts",
          env: { TZ: "Asia/Shanghai" },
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
          include: [
            "server/**/*.test.ts",
            "scripts/**/*.test.?(c|m)[jt]s?(x)",
            "src/features/**/domain/**/*.test.ts",
            "src/features/**/lesson/**/*.test.ts",
          ],
          env: { TZ: "Asia/Shanghai" },
        },
      },
      {
        extends: true,
        test: {
          name: "meta",
          environment: "node",
          include: ["src/app/lint-constraints.test.ts"],
          env: { TZ: "Asia/Shanghai" },
        },
      },
    ],
  },
});
