import type { ChallengeFailureCounts, ChallengeStats } from "../domain/challengeSession.ts";
import { normalizeWaveSeed, type WavePreset } from "../domain/waveGenerator.ts";

export type ChallengeRecord = {
  stats: ChallengeStats;
  reputation: number;
  failureCounts?: ChallengeFailureCounts;
};
export type ChallengeRecords = { last: ChallengeRecord; best: ChallengeRecord };
const PREFIX = "computing-lab:lunch-challenge:v3:";
const LIMIT = 30;
function keyFor(preset: WavePreset, seed: string, variant: string) {
  return `${PREFIX}${preset}:${encodeURIComponent(normalizeWaveSeed(seed))}:${variant.slice(0, 100)}`;
}
function validRecord(raw: unknown): raw is ChallengeRecord {
  if (!raw || typeof raw !== "object") return false;
  const record = raw as ChallengeRecord;
  if (!Number.isFinite(record.reputation) || record.reputation < 0 || !record.stats) return false;
  const keys: (keyof ChallengeStats)[] = [
    "elapsedTicks",
    "completedWaves",
    "onTime",
    "delivered",
    "late",
    "lost",
    "throughput",
    "maxQueue",
    "p95WaitTicks",
    "rescueUses",
    "bonusScore",
  ];
  if (
    record.failureCounts &&
    !["starvation", "stove-block", "delivery"].every((key) => {
      const count = record.failureCounts![key as keyof ChallengeFailureCounts];
      return Number.isInteger(count) && count >= 0;
    })
  )
    return false;
  return keys.every((key) => Number.isFinite(record.stats[key]) && record.stats[key] >= 0);
}
export function readChallengeRecord(
  preset: WavePreset,
  seed: string,
  variant: string,
): ChallengeRecords | null {
  try {
    const raw = JSON.parse(
      localStorage.getItem(keyFor(preset, seed, variant)) ?? "null",
    ) as ChallengeRecords | null;
    return raw && validRecord(raw.last) && validRecord(raw.best) ? raw : null;
  } catch {
    return null;
  }
}
export function writeChallengeRecord(
  preset: WavePreset,
  seed: string,
  variant: string,
  record: ChallengeRecord,
): void {
  if (!validRecord(record)) return;
  try {
    const previous = readChallengeRecord(preset, seed, variant);
    const best = previous?.best;
    const better =
      !best ||
      (preset === "endless-rush"
        ? record.stats.elapsedTicks > best.stats.elapsedTicks ||
          (record.stats.elapsedTicks === best.stats.elapsedTicks &&
            record.stats.onTime > best.stats.onTime)
        : record.stats.onTime > best.stats.onTime ||
          (record.stats.onTime === best.stats.onTime &&
            record.stats.lost + record.stats.late < best.stats.lost + best.stats.late));
    const key = keyFor(preset, seed, variant);
    // Rewrite as newest; bound the number of local seed records as well as each run.
    localStorage.removeItem(key);
    localStorage.setItem(key, JSON.stringify({ last: record, best: better ? record : best }));
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(
      (item): item is string => !!item?.startsWith(PREFIX),
    );
    for (const obsolete of keys.slice(0, Math.max(0, keys.length - LIMIT)))
      localStorage.removeItem(obsolete);
  } catch {
    /* Local scores are optional, including private browsing and full storage. */
  }
}
