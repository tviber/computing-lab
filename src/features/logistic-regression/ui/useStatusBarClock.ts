import { createSignal, onSettled } from "solid-js";

import { formatClockTime, msUntilNextMinute } from "../domain/clock.ts";

const MINUTE_MS = 60_000;

export function createStatusBarClock(): () => string {
  const [text, setText] = createSignal(formatClockTime(new Date()));

  onSettled(() => {
    let alignmentTimer: ReturnType<typeof setTimeout> | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let stopped = false;

    const sync = () => {
      if (stopped) return;
      setText(formatClockTime(new Date()));
    };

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

    const schedule = () => {
      clearTimers();
      if (stopped) return;
      alignmentTimer = setTimeout(() => {
        alignmentTimer = undefined;
        sync();
        ticker = setInterval(sync, MINUTE_MS);
      }, msUntilNextMinute(Date.now()));
    };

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

    return () => {
      stopped = true;
      clearTimers();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  });

  return text;
}
