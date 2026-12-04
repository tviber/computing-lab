import type { PyodideInterface } from "pyodide";
import { installPyodideWorker } from "../../../shared/worker/workerProtocol.ts";
import { assertPyCallable } from "../../../shared/lab/pyProxy.ts";

type RunRequest =
  | { id: number; kind: "priority"; code: string }
  | { id: number; kind: "compensate"; code: string }
  | { id: number; kind: "assign_stove"; code: string };

const PRIORITY_CALL = `[priority(u, w, c) for u in (False, True) for w in range(31) for c in (1, 3)]`;
const COMPENSATE_CALL = `[compensate(u, o, d, p) for u in (False, True) for o in range(31) for d in (False, True) for p in range(31)]`;
const STOVE_CALL = `[assign_stove(u, c, a, b) for u in (False, True) for c in (3, 5, 8) for a in (False, True) for b in (False, True)]`;

const SIGNATURES = {
  priority: "priority(urgent, wait, cook)",
  compensate: "compensate(urgent, overtime, delivered, price)",
  assign_stove: "assign_stove(urgent, cook, stove_a_free, stove_b_free)",
} as const;

async function runRequest(pyodide: PyodideInterface, request: RunRequest): Promise<object> {
  const globals = pyodide.toPy({});
  try {
    pyodide.runPython(request.code, { globals });
    const name = request.kind;
    assertPyCallable(globals, name, SIGNATURES[request.kind as keyof typeof SIGNATURES]);
    const call =
      request.kind === "compensate"
        ? COMPENSATE_CALL
        : request.kind === "assign_stove"
          ? STOVE_CALL
          : PRIORITY_CALL;
    const out = pyodide.runPython(call, { globals });
    try {
      const result = out.toJs() as unknown;
      if (request.kind === "assign_stove") return { result };
      if (Array.isArray(result)) {

        const name = request.kind;
        return {
          result: result.map((value, index) => {
            if (typeof value === "boolean") return value ? 1 : 0;
            if (value === undefined || value === null) {
              const args =
                name === "compensate"
                  ? `urgent=${index >= 1922}, overtime=${Math.floor((index % 1922) / 62)}, delivered=${index % 62 >= 31}, price=${index % 31}`
                  : `urgent=${index >= 62}, wait=${(index % 62) >> 1}, cook=${index % 2 === 0 ? 1 : 3}`;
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
