import type { PyodideInterface } from "pyodide";
import pyodidePkg from "pyodide/package.json";

type PyodideModule = {
  loadPyodide: (options: { indexURL: string }) => Promise<PyodideInterface>;
};

export const PYODIDE_VERSION: string = pyodidePkg.version;

const CDN_BASES = [
  `https://cdn.npmmirror.com/packages/pyodide/${PYODIDE_VERSION}/files/`,
  `https://cdn.jsdelivr.net/npm/pyodide@${PYODIDE_VERSION}/`,
  `https://unpkg.com/pyodide@${PYODIDE_VERSION}/`,
];

const CDN_TIMEOUT_MS = 8_000;

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export function pyodideBaseCandidates(baseUrl: string, hostname: string): string[] {
  const vendored = `${baseUrl}vendor/pyodide-${PYODIDE_VERSION}/`;
  return isLoopbackHost(hostname) ? [vendored] : [...CDN_BASES, vendored];
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) =>
      setTimeout(() => reject(new Error(`pyodide source timed out after ${ms}ms`)), ms),
    ),
  ]);
}

async function loadFrom(base: string): Promise<PyodideInterface> {
  const mod = (await import(/* @vite-ignore */ `${base}pyodide.mjs`)) as PyodideModule;
  return mod.loadPyodide({ indexURL: base });
}

let pyodideReady: Promise<PyodideInterface> | null = null;

export function getPyodide(): Promise<PyodideInterface> {
  if (!pyodideReady) {
    const bases = pyodideBaseCandidates(import.meta.env.BASE_URL, location.hostname);
    pyodideReady = (async () => {
      let lastError: unknown;
      for (const [index, base] of bases.entries()) {
        const attempt = loadFrom(base);
        void attempt.catch(() => undefined);
        try {

          return await (index === bases.length - 1
            ? attempt
            : withTimeout(attempt, CDN_TIMEOUT_MS));
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    })();
    pyodideReady.catch(() => {

      pyodideReady = null;
    });
  }
  return pyodideReady;
}
