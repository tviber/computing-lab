import { createSignal, onSettled } from "solid-js";

import { formatClockTime, msUntilNextMinute } from "../domain/clock.ts";

/** Length of one displayed minute. */
const MINUTE_MS = 60_000;

/**
 * Reactive `HH:mm` label for the simulated iOS status bar.
 *
 * Timing notes:
 * - The first tick is a `setTimeout` aimed at the next whole minute, so the label
 *   flips together with the wall clock instead of drifting by up to a minute.
 * - From then on a `setInterval` re-reads the wall clock every minute rather than
 *   counting "one minute from now", which absorbs timer latency.
 * - Background tabs throttle timers, so returning to the tab re-reads the clock
 *   and re-aligns the schedule; the timers are parked while the page is hidden.
 * - The teardown returned by `onSettled` clears every timer and latches
 *   `stopped`, so an unmounted phone can never write to the disposed signal.
 *
 * The timer is installed in `onSettled` (Solid 2's replacement for `onMount`) so
 * it only exists in a real browser, never during server-style rendering.
 *
 * @returns Accessor for the current `HH:mm` text.
 */
export function createStatusBarClock(): () => string {
  const [text, setText] = createSignal(formatClockTime(new Date()));

  onSettled(() => {
    let alignmentTimer: ReturnType<typeof setTimeout> | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let stopped = false;

    /** Reads the wall clock into the signal, unless the component unmounted. */
    const sync = () => {
      if (stopped) return;
      setText(formatClockTime(new Date()));
    };

    /** Cancels whichever timer is currently armed. */
    const clearTimers = () => {
      if (alignmentTimer !== undefined) {
        clearTimeout(alignmentTimer);
        alignmentTimer = undefined;
      }
      if (ticker !== undefined) {
        clearInterval(ticker);
        ticker = undefined;
      }
    };

    /** Arms the boundary-aligned first tick, then a one-minute ticker. */
    const schedule = () => {
      clearTimers();
      if (stopped) return;
      alignmentTimer = setTimeout(() => {
        alignmentTimer = undefined;
        sync();
        ticker = setInterval(sync, MINUTE_MS);
      }, msUntilNextMinute(Date.now()));
    };

    /** Re-syncs on tab changes; a hidden tab parks its timers entirely. */
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        clearTimers();
        return;
      }
      sync();
      schedule();
    };

    schedule();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Solid 2 forbids `onCleanup` inside `onSettled`; teardown is returned.
    return () => {
      stopped = true;
      clearTimers();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  });

  return text;
}
