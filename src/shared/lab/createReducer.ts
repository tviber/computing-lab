import { createSignal, type Accessor } from "solid-js";

type Slice = {
  read: Accessor<unknown>;
  write: (value: unknown) => void;
};

function createSlice(initialValue: unknown): Slice {
  const [read, write] = createSignal<unknown>(initialValue);
  return { read, write: (value) => write(value) };
}

export function createReducer<S extends object, A>(
  reducer: (state: S, action: A) => S,
  initialState: S,
): [Accessor<S>, (action: A) => void] {
  let current = initialState;
  const state = Object.create(Object.getPrototypeOf(initialState)) as S;
  const keys = Reflect.ownKeys(initialState);
  const keySet = new Set(keys);
  const slices = new Map<PropertyKey, Slice>();

  for (const key of keys) {
    const slice = createSlice(Reflect.get(initialState, key));
    slices.set(key, slice);
    Object.defineProperty(state, key, {
      enumerable: Object.prototype.propertyIsEnumerable.call(initialState, key),
      configurable: false,
      get: slice.read,
    });
  }

  const dispatch = (action: A) => {
    const next = reducer(current, action);
    if (Object.is(next, current)) return;
    const nextKeys = Reflect.ownKeys(next);
    if (nextKeys.length !== keys.length || nextKeys.some((key) => !keySet.has(key))) {
      throw new Error("createReducer: reducers must preserve the top-level state keys");
    }
    const previous = current;
    current = next;
    for (const key of keys) {
      const value = Reflect.get(next, key);
      if (!Object.is(Reflect.get(previous, key), value)) {
        slices.get(key)?.write(value);
      }
    }
  };

  return [() => state, dispatch];
}
