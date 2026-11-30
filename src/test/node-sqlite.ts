/**
 * Test-only entry point for `node:sqlite`.
 *
 * Vitest runs the jsdom project with `resolve.noExternal: true`, so every static
 * import gets bundled. `node:sqlite` is a scheme-only built-in that is missing
 * from `module.builtinModules` on Node 22/26 and on Bun, so Vitest's external
 * list never covers it and rolldown refuses to bundle it:
 *
 *     Cannot bundle Node.js built-in "node:sqlite"
 *
 * Loading it through `createRequire` keeps the reference dynamic — the bundler
 * leaves it alone — and the module still resolves to the real built-in at
 * runtime. `vitest.config.ts` aliases `node:sqlite` here for the jsdom project
 * only; the server project imports the built-in directly.
 *
 * Types are unaffected: TypeScript still resolves `node:sqlite` through
 * `@types/node`, and the alias only exists inside Vitest.
 */
import { createRequire } from "node:module";

const nodeRequire = createRequire(import.meta.url);

const sqlite = nodeRequire("node:sqlite") as typeof import("node:sqlite");

export const { DatabaseSync, StatementSync } = sqlite;

export default sqlite;
