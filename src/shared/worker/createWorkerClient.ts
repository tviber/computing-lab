import type { WorkerRequestBase, WorkerResponse } from "./workerProtocol.ts";
import {
  PYODIDE_LOAD_TIMEOUT_MESSAGE,
  PYODIDE_RUN_FAILED_MESSAGE,
  PYODIDE_RUN_TIMEOUT_MESSAGE,
  PYODIDE_WORKER_RELEASED_MESSAGE,
} from "./workerErrors.ts";

export const WORKER_RUN_TIMEOUT_MS = 15_000;
export const WORKER_LOAD_TIMEOUT_MS = 90_000;
export const WORKER_IDLE_TIMEOUT_MS = 90_000;
export const WORKER_HIDDEN_IDLE_TIMEOUT_MS = 30_000;

type Pending = {
  resolve: (payload: object) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;

  executing: boolean;

  timeoutMs: number;
};

export type WorkerClient = {

  run: <TPayload extends object = Record<string, unknown>>(
    message: Record<string, unknown>,
    timeoutMs?: number,
  ) => Promise<TPayload>;

  warm: () => void;

  dispose: () => void;
};

export type WorkerClientOptions = {

  idleTimeoutMs?: number;

  hiddenIdleTimeoutMs?: number;

  pageLifecycle?: boolean;
};

export function createWorkerClient(
  spawn: () => Worker,
  options: WorkerClientOptions = {},
): WorkerClient {
  let worker: Worker | null = null;
  let seq = 0;
  const pending = new Map<number, Pending>();
  const idleTimeoutMs = options.idleTimeoutMs ?? WORKER_IDLE_TIMEOUT_MS;
  const hiddenIdleTimeoutMs = options.hiddenIdleTimeoutMs ?? WORKER_HIDDEN_IDLE_TIMEOUT_MS;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let pageHidden = false;

  function clearIdleTimer(): void {
    if (idleTimer === null) return;
    clearTimeout(idleTimer);
    idleTimer = null;
  }

  function killWorker(message = PYODIDE_RUN_TIMEOUT_MESSAGE): void {
    clearIdleTimer();
    worker?.terminate();
    worker = null;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(message));
    }
    pending.clear();
  }

  function scheduleIdleRelease(): void {
    clearIdleTimer();
    if (worker === null || pending.size > 0) return;
    const delay = pageHidden ? hiddenIdleTimeoutMs : idleTimeoutMs;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      killWorker(PYODIDE_WORKER_RELEASED_MESSAGE);
    }, delay);
  }

  function onTimeout(id: number): void {
    const entry = pending.get(id);
    if (!entry) return;
    if (entry.executing) {
      killWorker();
      return;
    }
    pending.delete(id);
    entry.reject(new Error(PYODIDE_LOAD_TIMEOUT_MESSAGE));
    scheduleIdleRelease();
  }

  function ensureWorker(): Worker {
    if (worker) return worker;
    clearIdleTimer();
    worker = spawn();
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const data = event.data;
      const entry = pending.get(data.id);
      if (!entry) return;
      if ("phase" in data && data.phase === "executing") {
        entry.executing = true;
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => onTimeout(data.id), entry.timeoutMs);
        return;
      }
      pending.delete(data.id);
      clearTimeout(entry.timer);
      if ("ok" in data && data.ok) {
        const payload = { ...data } as Record<string, unknown>;
        delete payload.id;
        delete payload.ok;
        entry.resolve(payload);
      } else {
        entry.reject(new Error("error" in data ? data.error : PYODIDE_RUN_FAILED_MESSAGE));
      }
      scheduleIdleRelease();
    };
    worker.onerror = () => killWorker();
    return worker;
  }

  function onPageHide(): void {
    killWorker(PYODIDE_WORKER_RELEASED_MESSAGE);
  }

  function onVisibilityChange(): void {
    const hidden = document.visibilityState === "hidden";
    if (hidden === pageHidden) return;
    pageHidden = hidden;
    if (worker !== null) scheduleIdleRelease();
  }

  const canObservePage = typeof window !== "undefined" && typeof document !== "undefined";
  const pageLifecycle = canObservePage && (options.pageLifecycle ?? true);
  if (pageLifecycle) {
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  return {
    run<TPayload extends object = Record<string, unknown>>(
      message: Record<string, unknown>,
      timeoutMs = WORKER_RUN_TIMEOUT_MS,
    ): Promise<TPayload> {
      clearIdleTimer();
      const w = ensureWorker();
      const id = (seq += 1);
      return new Promise((resolve, reject) => {
        pending.set(id, {
          resolve: resolve as (payload: object) => void,
          reject,
          timer: setTimeout(() => onTimeout(id), WORKER_LOAD_TIMEOUT_MS),
          executing: false,
          timeoutMs,
        });
        w.postMessage({ id, ...message } satisfies WorkerRequestBase);
      });
    },
    warm(): void {
      clearIdleTimer();
      ensureWorker();
      scheduleIdleRelease();
    },
    dispose(): void {
      if (pageLifecycle) {
        window.removeEventListener("pagehide", onPageHide);
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      killWorker(PYODIDE_WORKER_RELEASED_MESSAGE);
    },
  };
}
