export type Rng = () => number;

export function makeRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

export function rngInt(rng: Rng, lo: number, hi: number): number {
  return lo + (rng() % (hi - lo + 1));
}

export function rngShuffleIndices(rng: Rng, length: number): number[] {
  const order = Array.from({ length }, (_value, index) => index);
  for (let i = length - 1; i > 0; i -= 1) {
    const j = rng() % (i + 1);
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  return order;
}
