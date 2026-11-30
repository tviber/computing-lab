import { cpus } from "node:os";

/**
 * Shared worker budget for the two test runners.
 *
 * Both Vitest and Playwright used to hard-code `2` workers so a low-memory
 * development machine would not thrash. That cap also throttled every ordinary
 * multi-core machine to a third of its capacity, so the default is now derived
 * from the core count and an explicit environment variable always wins.
 *
 * Defaults: `ceil(cores / 2)` clamped to `[2, 4]` — an 8-core laptop gets 4
 * workers, a 2-core CI container gets 2, and nothing ever spawns one process
 * per core (each Vitest worker is a child process with its own jsdom heap).
 */

/** Lowest worker count worth starting; below this the pool overhead dominates. */
const MIN_WORKERS = 2;

/** Ceiling for the derived default. More workers mostly cost memory, not time. */
const MAX_WORKERS = 4;

/** Hard ceiling for an explicit override so a typo cannot fork-bomb the host. */
const MAX_OVERRIDE = 32;

/**
 * Resolves the worker count for a test runner.
 *
 * @param raw Explicit override, normally read from an environment variable.
 * @param cores Machine core count, injectable so the rule stays testable.
 * @returns A worker count between 1 and 32.
 */
export function resolveWorkerCount(raw: string | undefined, cores: number = cpus().length): number {
  const parsed = Number.parseInt((raw ?? "").trim(), 10);
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.min(parsed, MAX_OVERRIDE);
  }
  const derived = Math.ceil((Number.isFinite(cores) && cores > 0 ? cores : 2) / 2);
  return Math.max(MIN_WORKERS, Math.min(MAX_WORKERS, derived));
}
