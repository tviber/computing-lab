import type { PyodideInterface } from "pyodide";
import { getPyodide } from "../lab/pyodideRuntime.ts";

export type WorkerRequestBase = { id: number };

export type WorkerPhaseMessage = { id: number; phase: "executing" };
export type WorkerOkMessage<TPayload extends object = Record<string, unknown>> = {
  id: number;
  ok: true;
} & TPayload;
export type WorkerErrorMessage = { id: number; ok: false; error: string };
export type WorkerResponse<TPayload extends object = Record<string, unknown>> =
  WorkerPhaseMessage | WorkerOkMessage<TPayload> | WorkerErrorMessage;

export function installPyodideWorker<TRequest extends WorkerRequestBase>(
  runRequest: (pyodide: PyodideInterface, request: TRequest) => Promise<object>,
): void {

  getPyodide().catch(() => undefined);
  self.onmessage = (event: MessageEvent<TRequest>) => {
    const request = event.data;
    void (async (): Promise<WorkerOkMessage | WorkerErrorMessage> => {
      const pyodide = await getPyodide();

      self.postMessage({ id: request.id, phase: "executing" } satisfies WorkerPhaseMessage);
      const payload = await runRequest(pyodide, request);
      return { id: request.id, ok: true, ...payload };
    })()
      .then((response) => self.postMessage(response))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        self.postMessage({
          id: request.id,
          ok: false,
          error: message,
        } satisfies WorkerErrorMessage);
      });
  };
}
