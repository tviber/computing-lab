/**
 * Pyodide module worker for the lunch-shift lab — runs student Python only
 * in the browser; the server never sees or executes it.
 *
 *   kind "priority": run the priority code, then evaluate
 *                    priority(urgent, wait, cook) for every one of the
 *                    2×31×2 = 124 input combinations → a flat value table.
 *   kind "assign_stove": 24 combinations of urgency, cook time and free stoves.
 *   Dispatch and prep rules: one call per replay fixture.
 *
 * Each run gets a fresh globals dict so runs can't leak state.
 */

/// <reference lib="webworker" />

import type { PyodideInterface } from "pyodide";
import { installPyodideWorker } from "../../../shared/worker/workerProtocol.ts";
import { assertPyCallable, withPyValue } from "../../../shared/lab/pyProxy.ts";
import { DELIVERY_CASES, DELIVERY_PAIR_CASES } from "../domain/delivery.ts";
import { PREP_CASES } from "../domain/prep.ts";

type RunRequest = { id: number; kind: keyof typeof SIGNATURES; code: string };

const PRIORITY_CALL = `[priority(u, w, c) for u in (False, True) for w in range(31) for c in (1, 3)]`;
const STOVE_CALL = `[assign_stove(u, c, a, b) for u in (False, True) for c in (3, 5, 8) for a in (False, True) for b in (False, True)]`;

const SIGNATURES = {
  priority: "priority(urgent, wait, cook)",
  assign_stove: "assign_stove(urgent, cook, stove_a_free, stove_b_free)",
  pick_delivery: "pick_delivery(ready_orders)",
  pick_delivery_pair: "pick_delivery_pair(ready_orders)",
  decide_prep: "decide_prep(recent_orders, warming_rack)",
} as const;

const REPLAY_ARGS = {
  pick_delivery: () => DELIVERY_CASES.map(({ readyOrders }) => [readyOrders]),
  pick_delivery_pair: () => DELIVERY_PAIR_CASES.map(({ readyOrders }) => [readyOrders]),
  decide_prep: () => PREP_CASES.map(({ recentOrders, warmingRack }) => [recentOrders, warmingRack]),
};

async function runRequest(pyodide: PyodideInterface, request: RunRequest): Promise<object> {
  const globals = pyodide.toPy({});
  try {
    pyodide.runPython(request.code, { globals });
    const name = request.kind;
    assertPyCallable(globals, name, SIGNATURES[name]);
    if (name !== "priority" && name !== "assign_stove") {
      // Decode JSON in Python so every case has native, independent lists and dicts.
      globals.set("_lunch_replay_json", JSON.stringify(REPLAY_ARGS[name]()));
      const out = pyodide.runPython(
        `[${name}(*args) for args in __import__("json").loads(_lunch_replay_json)]`,
        { globals },
      );
      return withPyValue(out, (value) => {
        let result: unknown;
        try {
          result = value.toJs({ create_proxies: false });
        } catch {
          throw new Error(`请检查 ${SIGNATURES[name]} 的返回值是否符合右栏约定。`);
        }
        return { result: Array.isArray(result) ? result.map((entry) => entry ?? null) : result };
      });
    }
    const call = request.kind === "assign_stove" ? STOVE_CALL : PRIORITY_CALL;
    const out = pyodide.runPython(call, { globals });
    try {
      const result = out.toJs() as unknown;
      if (request.kind === "assign_stove") return { result };
      if (Array.isArray(result)) {
        // None → name the exact case instead of a table-index error later;
        // True/False are perfectly good answers → 1/0.
        return {
          result: result.map((value, index) => {
            if (typeof value === "boolean") return value ? 1 : 0;
            if (value === undefined || value === null) {
              const args = `urgent=${index >= 62}, wait=${(index % 62) >> 1}, cook=${index % 2 === 0 ? 1 : 3}`;
              throw new Error(`${name}(${args}) 没有返回数。是不是有的情况忘了写 return？`);
            }
            return value;
          }),
        };
      }
      return { result };
    } finally {
      out.destroy();
    }
  } finally {
    globals.destroy();
  }
}

installPyodideWorker<RunRequest>(runRequest);
