import type { RushOrderSeed } from "./rushGame.ts";

export const WAVE_TICKS = 150;
export const CHALLENGE_DURATION = 650;
export const REPUTATION_LIMIT = 3;
export const WAVE_PRESETS = [
  {
    id: "slow-flood",
    title: "全慢菜潮",
    description: "普通牛肉面集中到店，加急炒饭随后赶来。试试能否留住 B 灶。",
  },
  {
    id: "urgent-burst",
    title: "加急突发潮",
    description: "每隔 8–10 秒突发 3–4 张加急单，考验排单与跑堂节奏。",
  },
  {
    id: "starvation-trap",
    title: "饥饿陷阱",
    description: "加急不断，普通单越等越久。只看 urgent 会让老订单饿死。",
  },
  {
    id: "endless-rush",
    title: "无尽压力模式",
    description: "每 15 秒升一波，间隔缩短、加急与慢菜增加。3 次流失或晚送即打烊。",
  },
] as const;
export type WavePreset = (typeof WAVE_PRESETS)[number]["id"];

export function normalizeWaveSeed(seed: string): string {
  return seed.trim().slice(0, 64) || "lunch-2026";
}
/** FNV-1a + Mulberry32: stable across browsers, no global/random clock state. */
export function waveRandom(seed: string): () => number {
  let value = 2166136261;
  for (const char of seed) value = Math.imul(value ^ char.charCodeAt(0), 16777619) >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
export function waveDifficulty(wave: number) {
  const level = Number.isFinite(wave) ? Math.max(1, Math.min(10000, Math.trunc(wave))) : 1;
  return {
    wave: level,
    interval: Math.max(5, 48 - (level - 1) * 4),
    urgentRatio: Math.min(0.85, 0.2 + (level - 1) * 0.065),
    slowRatio: Math.min(0.6, 0.12 + (level - 1) * 0.045),
  };
}
export function challengeUnlocked(passed: readonly number[], freeNavigation: boolean): boolean {
  return freeNavigation || [1, 2, 3, 4].every((stage) => passed.includes(stage));
}

/** Finite presets stop arrivals at 25s, leaving 40s to clear the queue. Endless
 * waves have independent random streams, so requesting/replaying one is order independent. */
export function generateWave(preset: WavePreset, seed: string, wave = 1): RushOrderSeed[] {
  const difficulty = waveDifficulty(wave);
  const random = waveRandom(`${normalizeWaveSeed(seed)}:${preset}:${difficulty.wave}`);
  const result: RushOrderSeed[] = [];
  const start = preset === "endless-rush" ? (difficulty.wave - 1) * WAVE_TICKS : 0;
  const add = (arrival: number, slow: boolean, urgent: boolean, patience?: number) => {
    const trueDish = slow ? "牛肉面" : "蛋炒饭";
    result.push({
      id: `W${difficulty.wave}-${result.length + 1}`,
      arrival: start + arrival,
      trueDish,
      urgent,
      patience,
      request: `${trueDish}，${urgent ? "加急！" : "正常做。"}`,
    });
  };
  if (preset === "slow-flood") {
    for (let group = 0; group < 3; group++) {
      const at = group * 80 + Math.floor(random() * 8);
      for (let i = 0; i < 3; i++) add(at + i * 2, true, false);
      add(at + 12, false, true, 70);
    }
  } else if (preset === "urgent-burst") {
    add(0, false, false);
    let at = 30;
    while (at < 250) {
      const count = 3 + Math.floor(random() * 2);
      for (let i = 0; i < count; i++) add(at, false, true, 130);
      add(at + 45, random() < 0.3, false);
      at += 80 + Math.floor(random() * 21);
    }
  } else if (preset === "starvation-trap") {
    for (let i = 0; i < 3; i++) add(0, false, false, 150 + i * 15);
    for (let at = 0; at < 250; at += 18 + Math.floor(random() * 5)) add(at, false, true, 140);
  } else {
    for (let at = 0; at < WAVE_TICKS; at += difficulty.interval) {
      // Stratified draws guarantee that the growing proportions remain visible in short waves.
      const phase = result.length;
      const urgent = (phase * 0.618 + random() * 0.12) % 1 < difficulty.urgentRatio;
      const slow = (phase * 0.382 + random() * 0.12) % 1 < difficulty.slowRatio;
      add(at, slow, urgent);
    }
  }
  return result.sort((a, b) => a.arrival - b.arrival);
}
