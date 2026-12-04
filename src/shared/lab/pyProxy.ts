export type PyCallableHandle = {
  callKwargs: (...args: unknown[]) => unknown;
};

function isObjectLike(value: unknown): value is object {
  return value !== null && (typeof value === "object" || typeof value === "function");
}

export function destroyIfProxy(value: unknown): void {
  if (!isObjectLike(value)) return;
  const destroy = (value as { destroy?: unknown }).destroy;
  if (typeof destroy === "function") destroy.call(value);
}

export function withPyValue<T, R>(value: T, use: (value: T) => R): R {
  try {
    return use(value);
  } finally {
    destroyIfProxy(value);
  }
}

function isPyCallable(value: unknown): value is PyCallableHandle {
  return (
    isObjectLike(value) && typeof (value as { callKwargs?: unknown }).callKwargs === "function"
  );
}

export function assertPyCallable(
  globals: { get: (name: string) => unknown },
  name: string,
  signature: string,
): void {
  const callable = globals.get(name);
  try {
    if (!isPyCallable(callable)) {
      throw new Error(`需要一个函数 ${signature}`);
    }
  } finally {
    destroyIfProxy(callable);
  }
}
