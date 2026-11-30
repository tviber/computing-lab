import { render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStatusBarClock } from "./useStatusBarClock.ts";

/**
 * The status-bar clock is the only piece of device chrome with real behaviour:
 * it owns two timers and a document listener, and it survives in every phone
 * stage in the app. These tests drive the timers explicitly so a regression in
 * the alignment or the teardown shows up here instead of as a leaked timer in
 * production.
 *
 * Only the timer primitives and `Date` are faked — Solid's own scheduling runs
 * on microtasks, which must stay real for the settle flush to complete.
 */

/** Mounts the hook and exposes its accessor. */
function mountClock() {
  let read: (() => string) | undefined;
  function Harness() {
    read = createStatusBarClock();
    return null;
  }
  const rendered = render(() => <Harness />);
  if (!read) throw new Error("the clock accessor was never created");
  const clock = read;
  return { text: () => clock(), unmount: rendered.unmount };
}

/**
 * Advances the faked timers and then flushes Solid's scheduler.
 *
 * Solid 2 stages a write made outside a flush: the read keeps returning the
 * committed value until the flush carries it. Timer callbacks are exactly that
 * case, so every advance has to be followed by `flush()` for the accessor to
 * report the new minute.
 */
function tick(ms: number) {
  vi.advanceTimersByTime(ms);
  flush();
}

/** Overrides `document.visibilityState` for the duration of one test. */
function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

describe("createStatusBarClock", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    vi.setSystemTime(new Date(2026, 10, 30, 10, 0, 30));
  });

  afterEach(() => {
    vi.useRealTimers();
    setVisibility("visible");
  });

  it("starts on the current wall-clock minute", () => {
    const clock = mountClock();
    expect(clock.text()).toBe("10:00");
    clock.unmount();
  });

  it("arms exactly one timer and no repeating ticker before the first boundary", () => {
    const clock = mountClock();
    expect(vi.getTimerCount()).toBe(1);
    clock.unmount();
  });

  it("flips on the minute boundary rather than a full minute after mount", () => {
    const clock = mountClock();
    // Mounted 30s into the minute, so 29_999ms must still read 10:00.
    tick(29_999);
    expect(clock.text()).toBe("10:00");

    tick(1);
    expect(clock.text()).toBe("10:01");
    clock.unmount();
  });

  it("keeps ticking every minute after the first alignment", () => {
    const clock = mountClock();
    tick(30_000);
    expect(clock.text()).toBe("10:01");

    tick(60_000);
    expect(clock.text()).toBe("10:02");

    tick(60_000);
    expect(clock.text()).toBe("10:03");
    clock.unmount();
  });

  it("re-reads the wall clock instead of counting elapsed minutes", () => {
    const clock = mountClock();
    tick(30_000);
    expect(clock.text()).toBe("10:01");

    // Simulate the machine sleeping: the wall clock jumps far ahead, then the
    // ticker fires once more. Counting "one minute from now" would report
    // 10:02; re-reading the wall clock reports the real minute.
    vi.setSystemTime(new Date(2026, 10, 30, 10, 47, 0));
    tick(60_000);
    expect(clock.text()).toBe("10:48");
    clock.unmount();
  });

  it("clears every timer on unmount", () => {
    const clock = mountClock();
    tick(30_000);
    // Past the boundary the alignment timer has been replaced by the ticker.
    expect(vi.getTimerCount()).toBe(1);

    clock.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cannot write to the signal after unmount", () => {
    const clock = mountClock();
    const before = clock.text();
    clock.unmount();

    // Advancing well past several boundaries must not throw or mutate anything.
    expect(() => tick(10 * 60_000)).not.toThrow();
    expect(clock.text()).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("parks its timers while the page is hidden", () => {
    const clock = mountClock();
    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    flush();
    expect(vi.getTimerCount()).toBe(0);
    clock.unmount();
  });

  it("re-syncs immediately when the page becomes visible again", () => {
    const clock = mountClock();
    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    flush();

    // Time passes while hidden; throttled timers never fire.
    vi.setSystemTime(new Date(2026, 10, 30, 12, 34, 20));
    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    flush();

    expect(clock.text()).toBe("12:34");
    expect(vi.getTimerCount()).toBe(1);
    clock.unmount();
  });

  it("re-aligns to the next boundary after coming back", () => {
    const clock = mountClock();
    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    flush();

    vi.setSystemTime(new Date(2026, 10, 30, 12, 34, 20));
    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    flush();

    // 40s left in the minute: the realigned timer must not fire before that.
    tick(39_999);
    expect(clock.text()).toBe("12:34");
    tick(1);
    expect(clock.text()).toBe("12:35");
    clock.unmount();
  });

  it("removes its visibilitychange listener on unmount", () => {
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");

    const clock = mountClock();
    const added = add.mock.calls.filter(([type]) => type === "visibilitychange");
    expect(added).toHaveLength(1);

    clock.unmount();
    const removed = remove.mock.calls.filter(([type]) => type === "visibilitychange");
    expect(removed).toHaveLength(1);
    // The exact same handler reference must come back out of the registry.
    expect(removed[0][1]).toBe(added[0][1]);

    add.mockRestore();
    remove.mockRestore();
  });

  it("stops reacting to visibility changes once unmounted", () => {
    const clock = mountClock();
    const before = clock.text();
    clock.unmount();

    setVisibility("hidden");
    expect(() => document.dispatchEvent(new Event("visibilitychange"))).not.toThrow();
    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    flush();

    expect(vi.getTimerCount()).toBe(0);
    expect(clock.text()).toBe(before);
  });
});
