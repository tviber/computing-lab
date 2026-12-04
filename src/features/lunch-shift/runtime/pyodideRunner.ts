import {
  createWorkerClient,
  WORKER_RUN_TIMEOUT_MS,
} from "../../../shared/worker/createWorkerClient.ts";

const client = createWorkerClient(
  () => new Worker(new URL("./pyodide.worker.ts", import.meta.url), { type: "module" }),
);

export const warmPyodide = client.warm;

export async function runPriorityTable(
  code: string,
  timeoutMs = WORKER_RUN_TIMEOUT_MS,
): Promise<unknown> {
  const payload = await client.run<{ result: unknown }>({ kind: "priority", code }, timeoutMs);
  return payload.result;
}

export async function runCompensateTable(
  code: string,
  timeoutMs = WORKER_RUN_TIMEOUT_MS,
): Promise<unknown> {
  const payload = await client.run<{ result: unknown }>({ kind: "compensate", code }, timeoutMs);
  return payload.result;
}

export async function runStoveTable(
  code: string,
  timeoutMs = WORKER_RUN_TIMEOUT_MS,
): Promise<unknown> {
  const payload = await client.run<{ result: unknown }>({ kind: "assign_stove", code }, timeoutMs);
  return payload.result;
}
