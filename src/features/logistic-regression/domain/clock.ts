export type ClockReading = {

  getHours(): number;

  getMinutes(): number;
};

const HOURS_PER_DAY = 24;

const MINUTES_PER_HOUR = 60;

function normalizeSegment(value: number, span: number): number {
  if (!Number.isFinite(value)) return 0;
  return ((Math.trunc(value) % span) + span) % span;
}

export function formatClockTime(reading: ClockReading): string {
  const hours = normalizeSegment(reading.getHours(), HOURS_PER_DAY);
  const minutes = normalizeSegment(reading.getMinutes(), MINUTES_PER_HOUR);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function msUntilNextMinute(now: number): number {
  const sinceMinute = normalizeSegment(now, MINUTES_PER_HOUR * 1000);
  return MINUTES_PER_HOUR * 1000 - sinceMinute;
}
