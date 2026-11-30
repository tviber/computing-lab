import { describe, expect, it } from "vitest";

import { formatClockTime, msUntilNextMinute, type ClockReading } from "./clock.ts";

/** A `ClockReading` stub that only exposes the two fields the formatter reads. */
function reading(hours: number, minutes: number): ClockReading {
  return { getHours: () => hours, getMinutes: () => minutes };
}

describe("formatClockTime", () => {
  it("formats midnight as 00:00", () => {
    expect(formatClockTime(reading(0, 0))).toBe("00:00");
  });

  it("zero-pads single-digit minutes", () => {
    expect(formatClockTime(reading(9, 5))).toBe("09:05");
  });

  it("zero-pads a single-digit hour", () => {
    expect(formatClockTime(reading(7, 41))).toBe("07:41");
  });

  it("keeps the last minute of the day as 23:59", () => {
    expect(formatClockTime(reading(23, 59))).toBe("23:59");
  });

  it("uses a 24-hour clock with no AM/PM suffix", () => {
    expect(formatClockTime(reading(13, 30))).toBe("13:30");
  });

  it("reads a real Date in the configured Asia/Shanghai timezone", () => {
    // vitest.config.ts pins TZ=Asia/Shanghai, so this timestamp is 9:41 local.
    expect(formatClockTime(new Date(2026, 10, 30, 9, 41))).toBe("09:41");
  });

  it("wraps out-of-range segments instead of rendering them verbatim", () => {
    expect(formatClockTime(reading(24, 60))).toBe("00:00");
    expect(formatClockTime(reading(-1, -1))).toBe("23:59");
    expect(formatClockTime(reading(25, 61))).toBe("01:01");
  });

  it("never renders NaN for a malformed reading", () => {
    expect(formatClockTime(reading(Number.NaN, Number.NaN))).toBe("00:00");
  });
});

describe("msUntilNextMinute", () => {
  it("waits a full minute on an exact boundary", () => {
    expect(msUntilNextMinute(0)).toBe(60_000);
    expect(msUntilNextMinute(1_800_000)).toBe(60_000);
  });

  it("returns the remainder for a mid-minute instant", () => {
    expect(msUntilNextMinute(1_000)).toBe(59_000);
    expect(msUntilNextMinute(59_999)).toBe(1);
  });

  it("only ever returns a positive delay within one minute", () => {
    for (const now of [0, 1, 999, 30_000, 59_999, 1_800_001, 1_700_000_123]) {
      const delay = msUntilNextMinute(now);
      expect(delay).toBeGreaterThan(0);
      expect(delay).toBeLessThanOrEqual(60_000);
    }
  });
});
