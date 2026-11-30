/**
 * Wall-clock formatting for the simulated iPhone status bar.
 *
 * The status bar is decorative chrome, but its time should still read like a
 * real device clock: 24-hour `HH:mm` (a Chinese-locale phone never shows AM/PM),
 * zero-padded minutes, and stable digit widths so the label does not shift when
 * the minute changes.
 *
 * `reading` is typed structurally instead of as `Date` because domain code here
 * is not allowed to touch the `Date` global (see the `no-restricted-globals`
 * rule in `eslint.config.js`); every real `Date` satisfies this shape.
 */
export type ClockReading = {
  /** Local hours, normally 0–23. */
  getHours(): number;
  /** Local minutes, normally 0–59. */
  getMinutes(): number;
};

/** Segments per hour; used to wrap out-of-range readings instead of throwing. */
const HOURS_PER_DAY = 24;

/** Segments per hour. */
const MINUTES_PER_HOUR = 60;

/**
 * Wraps a clock segment into `[0, span)`.
 *
 * Non-finite input becomes `0` so a malformed reading can never render `NaN` in
 * the UI, and out-of-range values wrap rather than crash.
 *
 * @param value Raw segment value.
 * @param span Segment count (24 for hours, 60 for minutes).
 * @returns An integer in `[0, span)`.
 */
function normalizeSegment(value: number, span: number): number {
  if (!Number.isFinite(value)) return 0;
  return ((Math.trunc(value) % span) + span) % span;
}

/**
 * Formats one clock reading as the status-bar time.
 *
 * @param reading The instant to render, usually `new Date()`.
 * @returns `HH:mm` in 24-hour form, e.g. `00:07`, `09:41`, `23:59`.
 */
export function formatClockTime(reading: ClockReading): string {
  const hours = normalizeSegment(reading.getHours(), HOURS_PER_DAY);
  const minutes = normalizeSegment(reading.getMinutes(), MINUTES_PER_HOUR);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Milliseconds from `now` until the next whole minute boundary.
 *
 * Aligning the first tick to the boundary keeps the displayed minute exact
 * instead of lagging by up to 59 seconds behind the wall clock.
 *
 * @param now Epoch milliseconds, normally `Date.now()`.
 * @returns A delay in `(0, 60000]`.
 */
export function msUntilNextMinute(now: number): number {
  const sinceMinute = normalizeSegment(now, MINUTES_PER_HOUR * 1000);
  return MINUTES_PER_HOUR * 1000 - sinceMinute;
}
