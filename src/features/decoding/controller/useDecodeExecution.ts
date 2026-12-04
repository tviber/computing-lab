import { createMemo, createSignal, untrack } from "solid-js";

export type ExecutionResult<T> = {
  inputRevision: number;
  stageIndex: number;
  result: T;
};

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

export type DecodeExecutionOptions = {
  stageIndex: number;

  inputRevision: number;

  describeError?: (error: unknown) => string;
};

export function useDecodeExecution<T>(getOptions: () => DecodeExecutionOptions): {

  readonly running: boolean;

  readonly result: T | null;

  readonly error: string | null;

  execute: (task: () => Promise<T>) => Promise<void>;

  fail: (message: string) => void;

  clear: () => void;
} {
  const [envelope, setEnvelope] = createSignal<ExecutionResult<Outcome<T>> | null>(null);
  const [running, setRunning] = createSignal(false);

  let ticketSeq = 0;

  const fail = (message: string) => {
    const opts = untrack(getOptions);
    setEnvelope({
      stageIndex: opts.stageIndex,
      inputRevision: opts.inputRevision,
      result: { ok: false, error: message },
    });
  };

  const execute = async (task: () => Promise<T>) => {
    const opts = untrack(getOptions);
    const ticket = ++ticketSeq;
    const tag = { stageIndex: opts.stageIndex, inputRevision: opts.inputRevision };
    const settle = (result: Outcome<T>) => {
      const cur = untrack(getOptions);

      if (ticketSeq !== ticket) return;
      if (cur.stageIndex !== tag.stageIndex || cur.inputRevision !== tag.inputRevision) return;
      setEnvelope({ ...tag, result });
    };
    setRunning(true);
    setEnvelope(null);
    try {
      settle({ ok: true, value: await task() });
    } catch (error) {
      const describe = untrack(getOptions).describeError;
      settle({
        ok: false,
        error: describe?.(error) ?? (error instanceof Error ? error.message : String(error)),
      });
    } finally {
      if (ticketSeq === ticket) setRunning(false);
    }
  };

  const clear = () => {

    ticketSeq += 1;
    setEnvelope(null);
    setRunning(false);
  };

  const valid = createMemo(() => {
    const env = envelope();
    const opts = getOptions();
    return env && env.stageIndex === opts.stageIndex && env.inputRevision === opts.inputRevision
      ? env
      : null;
  });

  return {
    get running() {
      return running();
    },
    get result() {
      const v = valid();
      return v && v.result.ok ? v.result.value : null;
    },
    get error() {
      const v = valid();
      return v && !v.result.ok ? v.result.error : null;
    },
    execute,
    fail,
    clear,
  };
}
