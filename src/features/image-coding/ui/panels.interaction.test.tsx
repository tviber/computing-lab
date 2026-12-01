/**
 * Real interaction tests for the three panels whose whole point is that the
 * student changes something and watches two numbers move.
 *
 * `panels.test.tsx` covers rendering and the prop → callback wiring. This file
 * drives each panel through a small controlled harness (a signal plus the
 * reducer action the page would dispatch), so a click really flips state and the
 * rendered meters / 高亮 have to follow. No snapshots: every assertion reads a
 * live DOM value that the interaction is supposed to change.
 *
 * Solid 2 batches updates, so each interaction is followed by `flush()`;
 * `<For>` rebuilds the cell nodes, so elements are always re-queried.
 */

import { fireEvent, render, screen, within } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { badgeToMask } from "../domain/badge.ts";
import {
  bitmaskFromBase64,
  bitmaskToBase64,
  cloneMask,
  getBit,
  hamming,
  setBit,
} from "../domain/bits.ts";
import type { BitMask } from "../domain/bits.ts";
import { downsampleMask } from "../domain/downsample.ts";
import { officialBadge } from "../domain/fixtures.ts";
import { nnTable } from "../domain/quantize.ts";
import { forgePlan } from "../domain/solvability.ts";
import { getCodingStage } from "../domain/stages.ts";
import { BitBudgetPanel } from "./BitBudgetPanel.tsx";
import { ColorTerritoryPanel } from "./ColorTerritoryPanel.tsx";
import { ForgeBoardPanel, forgeShortfall } from "./ForgeBoardPanel.tsx";
import { MapHackPanel } from "./MapHackPanel.tsx";

const stage2 = getCodingStage(2)!;
const stage3 = getCodingStage(3)!;
const stage4 = getCodingStage(4)!;
const stage5 = getCodingStage(5)!;

/** The `<strong>` value of the `.coding-meters` row containing `label`. */
function meter(label: string): number {
  const rows = Array.from(document.querySelectorAll(".coding-meters li"));
  const row = rows.find((item) => item.textContent?.includes(label));
  return Number(row?.querySelector("strong")?.textContent ?? NaN);
}

/** Whole-panel text, for copy that is split across `<strong>`/text nodes. */
function panelText(): string {
  return (document.querySelector(".coding-panel")?.textContent ?? "").replace(/\s+/g, " ");
}

/** Clicks a cell by name and lets Solid apply the update. */
function clickCell(x: number, y: number) {
  fireEvent.click(screen.getByRole("gridcell", { name: `格子 ${x},${y}` }));
  flush();
}

/** Stage 2 as the page wires it: `paint-cell` toggles one cell of the draft board. */
function ForgeHarness() {
  const [board, setBoard] = createSignal<BitMask>(badgeToMask(officialBadge()));
  const toggle = (x: number, y: number) => {
    const next = cloneMask(board());
    setBit(next, x, y, getBit(next, x, y) === 1 ? 0 : 1);
    setBoard(next);
  };
  return (
    <ForgeBoardPanel
      board={board()}
      onResetBoard={() => setBoard(badgeToMask(officialBadge()))}
      onToggleCell={toggle}
      stage={stage2}
    />
  );
}

/** Stage 3 as the page wires it: `toggle-toner` adds or removes one cartridge. */
function TerritoryHarness(props: { initial: number[] }) {
  const [toners, setToners] = createSignal<number[]>(props.initial);
  const toggle = (index: number) =>
    setToners((current) =>
      current.includes(index) ? current.filter((value) => value !== index) : [...current, index],
    );
  return <ColorTerritoryPanel onToggleToner={toggle} stage={stage3} toners={toners()} />;
}

/** Stage 5 as the page wires it: `set-transfer` patches one of the three knobs. */
function BudgetHarness() {
  const [transfer, setTransfer] = createSignal<{ width: number; height: number; bits: 1 | 2 | 3 }>({
    width: 8,
    height: 8,
    bits: 3,
  });
  return (
    <BitBudgetPanel
      bits={transfer().bits}
      height={transfer().height}
      onTransfer={(next) => setTransfer((current) => ({ ...current, ...next }))}
      stage={stage5}
      width={transfer().width}
    />
  );
}

/** Stage 4 as the page wires it: `assign-override` rewrites one table slot. */
function MapHarness() {
  const defaults = nnTable(stage4.fixedLoadout ?? []);
  const [table, setTable] = createSignal<number[] | null>(null);
  const assign = (sourceIndex: number, target: number) => {
    const next = [...(table() ?? defaults)];
    next[sourceIndex] = target;
    setTable(next);
  };
  return <MapHackPanel onAssign={assign} stage={stage4} table={table()} />;
}

/** The `<tr>` of the mapping table whose source ink is `source`. */
function mapRow(source: string): HTMLTableRowElement {
  const rows = Array.from(
    document.querySelectorAll<HTMLTableRowElement>(
      ".coding-panel.map-hacker .coding-table tbody tr",
    ),
  );
  const found = rows.find(
    (item) => (item.querySelector("th")?.textContent ?? "").trim() === source,
  );
  if (!found) throw new Error(`no mapping row for ${source}`);
  return found;
}

/** What that row says the ink is printed as today. */
function printCell(source: string): string {
  return (mapRow(source).querySelectorAll("td")[0]?.textContent ?? "").trim();
}

/** The reassign chip carrying `toner` inside that row. */
function tonerChip(source: string, toner: string): HTMLButtonElement {
  const buttons = Array.from(mapRow(source).querySelectorAll("button"));
  const found = buttons.find((button) => (button.textContent ?? "").trim() === toner);
  if (!found) throw new Error(`no ${toner} chip in ${source}`);
  return found;
}

/** A cell whose flip *changes* the 8×8 pass code — the inverse of `forgePlan`. */
function majorityCell(mask: BitMask): { x: number; y: number } {
  const target = downsampleMask(mask, 8, 8);
  for (let y = 0; y < mask.height; y += 1) {
    for (let x = 0; x < mask.width; x += 1) {
      const probe = cloneMask(mask);
      setBit(probe, x, y, getBit(probe, x, y) === 1 ? 0 : 1);
      if (hamming(downsampleMask(probe, 8, 8), target) > 0) return { x, y };
    }
  }
  throw new Error("no code-changing cell found");
}

describe("stage 2 board: a click changes the pixel and both meters", () => {
  it("flips the clicked cell and moves the edit distance by exactly one", () => {
    render(() => <ForgeHarness />);
    const before = screen.getByRole("gridcell", { name: "格子 3,4" }).getAttribute("aria-pressed");
    const inkBefore = meter("画板墨格");
    expect(meter("与原图差异")).toBe(0);

    clickCell(3, 4);

    expect(screen.getByRole("gridcell", { name: "格子 3,4" })).toHaveAttribute(
      "aria-pressed",
      before === "true" ? "false" : "true",
    );
    expect(meter("与原图差异")).toBe(1);
    expect(meter("画板墨格")).toBe(before === "true" ? inkBefore - 1 : inkBefore + 1);

    clickCell(3, 4);

    expect(screen.getByRole("gridcell", { name: "格子 3,4" })).toHaveAttribute(
      "aria-pressed",
      before!,
    );
    expect(meter("与原图差异")).toBe(0);
    expect(meter("画板墨格")).toBe(inkBefore);
  });

  it("paints a touch drag across every cell it crosses", () => {
    render(() => <ForgeHarness />);
    const board = screen.getByRole("grid", { name: "16×16 证件画板" });
    Object.defineProperties(board, {
      clientWidth: { configurable: true, value: 160 },
      clientHeight: { configurable: true, value: 160 },
      clientLeft: { configurable: true, value: 1 },
      clientTop: { configurable: true, value: 1 },
    });
    board.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        top: 0,
        right: 162,
        bottom: 162,
        left: 0,
        width: 162,
        height: 162,
        toJSON: () => undefined,
      }) as DOMRect;

    const cells = screen.getAllByRole("gridcell");
    const start = cells[0];
    const target = cells.find(
      (cell, index) =>
        index > 0 && cell.getAttribute("aria-pressed") === start.getAttribute("aria-pressed"),
    )!;
    const startBefore = start.getAttribute("aria-pressed");
    const targetBefore = target.getAttribute("aria-pressed");
    const startName = start.getAttribute("aria-label")!;
    const targetName = target.getAttribute("aria-label")!;
    const targetIndex = cells.indexOf(target);
    const targetX = targetIndex % 16;
    const targetY = Math.floor(targetIndex / 16);

    fireEvent.pointerDown(start, { button: 0, clientX: 6, clientY: 6, pointerType: "touch" });
    flush();
    expect(screen.getByRole("gridcell", { name: startName })).toHaveAttribute(
      "aria-pressed",
      startBefore === "true" ? "false" : "true",
    );
    expect(screen.getByRole("gridcell", { name: targetName })).toHaveAttribute(
      "aria-pressed",
      targetBefore,
    );

    fireEvent.pointerMove(board, {
      clientX: 1 + targetX * 10 + 5,
      clientY: 1 + targetY * 10 + 5,
      pointerType: "touch",
    });
    flush();

    expect(screen.getByRole("gridcell", { name: targetName })).toHaveAttribute(
      "aria-pressed",
      targetBefore === "true" ? "false" : "true",
    );
    expect(meter("与原图差异")).toBe(2);
  });

  it("reaches eight edits while the pass code stays identical", () => {
    render(() => <ForgeHarness />);
    const plan = forgePlan(badgeToMask(officialBadge()), 8);
    expect(plan).toHaveLength(8);

    for (const { x, y } of plan) {
      clickCell(x, y);
      // The whole lesson of the stage: the code metre must not move.
      expect(meter("通行码不符")).toBe(0);
    }
    expect(meter("与原图差异")).toBe(8);
    expect(screen.getByText("（已够）")).toBeInTheDocument();
  });

  it("counts the shortfall down and lets go at exactly eight edits", () => {
    render(() => <ForgeHarness />);
    const shortfallText = () =>
      (document.querySelector(".coding-note.is-bad")?.textContent ?? "").replace(/\s+/g, "");

    // The page disables the submit button on `forgeShortfall(...) > 0`, so this
    // is the guard measured at every distance a student can stand on.
    expect(forgeShortfall(stage2, badgeToMask(officialBadge()))).toBe(8);
    expect(shortfallText()).toContain("还差8格才能上交");

    const plan = forgePlan(badgeToMask(officialBadge()), 8);
    plan.forEach(({ x, y }, index) => {
      clickCell(x, y);
      const remaining = 7 - index;
      if (remaining > 0) {
        expect(shortfallText()).toContain(`还差${remaining}格才能上交`);
        expect(document.querySelector(".coding-note.is-bad")).not.toBeNull();
      } else {
        expect(document.querySelector(".coding-note.is-bad")).toBeNull();
      }
    });
    expect(meter("与原图差异")).toBe(8);
  });

  it("keeps the code honest when a majority cell is flipped instead", () => {
    render(() => <ForgeHarness />);
    const rejected = majorityCell(badgeToMask(officialBadge()));
    clickCell(rejected.x, rejected.y);
    expect(meter("通行码不符")).toBeGreaterThan(0);
    expect(meter("与原图差异")).toBe(1);
  });

  it("restores the official artwork with one click", () => {
    render(() => <ForgeHarness />);
    for (const { x, y } of forgePlan(badgeToMask(officialBadge()), 8)) clickCell(x, y);
    expect(meter("与原图差异")).toBe(8);

    fireEvent.click(screen.getByRole("button", { name: "恢复官方原图" }));
    flush();
    expect(meter("与原图差异")).toBe(0);
  });
});

describe("stage 3 loadout: swapping a cartridge re-lights the merge lamp", () => {
  it("frees a slot, loads magenta and watches indigo+rosewood collapse together", () => {
    render(() => <TerritoryHarness initial={[0, 1, 2, 6]} />);

    // Merging is normal; the lesson is *which* inks merge. Without magenta,
    // rosewood pairs with cinnabar on the red cartridge.
    expect(screen.getByText(/紫檀 → 红/)).toBeInTheDocument();
    expect(screen.getByText(/朱砂 与 紫檀/)).toBeInTheDocument();
    expect(screen.queryByText(/靛青 与 紫檀/)).toBeNull();
    // Merged inks, but the shapes still separate every card: amber, not red.
    expect(document.querySelector(".coding-merged.is-collision")).toBeNull();
    expect(screen.getByText(/形状仍可区分/)).toBeInTheDocument();

    // Four slots are welded: magenta cannot be loaded until one is removed.
    expect(screen.getByRole("button", { name: /洋红/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /洋红/ }));
    flush();
    expect(screen.getByText(/紫檀 → 红/)).toBeInTheDocument();

    // Drop cyan, then load magenta.
    fireEvent.click(screen.getByRole("button", { name: /^青$/ }));
    flush();
    expect(panelText()).toContain("已装 3 / 4 支");
    expect(screen.getByRole("button", { name: /洋红/ })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /洋红/ }));
    flush();

    // Magenta now claims both trap carriers, so the indigo/rosewood pair is gone
    // as a difference: they print the same.
    expect(screen.getByText(/靛青 与 紫檀/)).toBeInTheDocument();
    expect(screen.getByText(/紫檀 → 洋红/)).toBeInTheDocument();
    expect(screen.getByText(/靛青 → 洋红/)).toBeInTheDocument();
    expect(screen.queryByText(/朱砂 与 紫檀/)).toBeNull();
    expect(document.querySelector(".coding-merged.has-merge")).not.toBeNull();
    // This merge eats real cards, so the lamp turns red — the receiver is lost.
    expect(document.querySelector(".coding-merged.is-collision")).not.toBeNull();
    expect(screen.getByText(/接收端已经分不清了/)).toBeInTheDocument();
  });

  it("splits the trap pair again when magenta is unloaded", () => {
    render(() => <TerritoryHarness initial={[0, 1, 6, 7]} />);
    expect(screen.getByText(/靛青 与 紫檀/)).toBeInTheDocument();
    expect(screen.getByText(/紫檀 → 洋红/)).toBeInTheDocument();
    expect(document.querySelector(".coding-merged.is-collision")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /洋红/ }));
    flush();

    expect(screen.queryByText(/靛青 与 紫檀/)).toBeNull();
    expect(screen.getByText(/紫檀 → 红/)).toBeInTheDocument();
    expect(screen.getByText(/朱砂 与 紫檀/)).toBeInTheDocument();
    // Six pairs still share cartridges, yet every card keeps its own shape:
    // the lamp cools back to amber and the note says the receiver is fine.
    expect(document.querySelector(".coding-merged.is-collision")).toBeNull();
    expect(screen.getByText(/形状仍可区分/)).toBeInTheDocument();
  });
});

describe("stage 4 mapping table: the row you click is the row that changes", () => {
  it("reprints the clicked ink and leaves its neighbour alone", () => {
    render(() => <MapHarness />);
    expect(printCell("玄墨")).toBe("黑");
    expect(printCell("靛青")).toBe("靛蓝");
    expect(printCell("竹青")).toBe("青");
    // The default table folds four pairs together and loses cards: red.
    expect(document.querySelector(".coding-merged.is-collision")).not.toBeNull();

    fireEvent.click(tonerChip("靛青", "黑"));
    flush();

    // The label moved by exactly one row: no 1-based/0-based drift.
    expect(printCell("靛青")).toBe("✎ 黑");
    expect(printCell("玄墨")).toBe("黑");
    expect(printCell("竹青")).toBe("青");
    expect(mapRow("靛青").className).toContain("is-overridden");
    expect(mapRow("玄墨").className).not.toContain("is-overridden");
    expect(mapRow("竹青").className).not.toContain("is-overridden");
    expect(document.querySelector(".coding-quota")?.textContent).toContain("已改 1");
    // One rewrite is enough: every card prints its own shape again.
    expect(document.querySelector(".coding-merged.is-collision")).toBeNull();
    expect(screen.getByText(/形状仍可区分/)).toBeInTheDocument();
  });

  it("lets the last row (素白) change too", () => {
    render(() => <MapHarness />);
    expect(printCell("素白")).toBe("纸白");

    fireEvent.click(tonerChip("素白", "黑"));
    flush();

    expect(printCell("素白")).toBe("✎ 黑");
    expect(document.querySelector(".coding-quota")?.textContent).toContain("已改 1");
  });
});

describe("stage 5 knobs: every move re-reads the budget", () => {
  const readout = () => document.querySelector(".coding-budget-formula")?.textContent ?? "";
  const bar = () => screen.getByRole("progressbar", { name: "比特预算条" });
  const slide = (name: string, value: string) => {
    fireEvent.input(screen.getByRole("slider", { name }), { target: { value } });
    flush();
  };

  it("raises width into the red, then drops the depth back inside the budget", () => {
    render(() => <BudgetHarness />);
    expect(readout()).toContain("8 × 8 × 3 = 192 / 256");
    expect(bar()).toHaveAttribute("aria-valuenow", "192");
    expect(document.querySelector(".coding-note.is-bad")).toBeNull();

    slide("传输宽度", "16");

    expect(readout()).toContain("16 × 8 × 3 = 384 / 256");
    expect(bar()).toHaveAttribute("aria-valuenow", "256"); // clamped, not overflowing
    expect(document.querySelector(".coding-budget-fill.is-over")).not.toBeNull();
    expect(screen.getByText(/超预算了：384 比特/)).toBeInTheDocument();

    slide("色深 bits", "1");

    expect(readout()).toContain("16 × 8 × 1 = 128 / 256");
    expect(document.querySelector(".coding-note.is-bad")).toBeNull();
    expect(screen.getByText(/还剩 128 比特/)).toBeInTheDocument();
    expect(panelText()).toContain("色深 1 bit（2 档）");
  });

  it("follows the height knob and the preset chips", () => {
    render(() => <BudgetHarness />);
    // The presets live in their own labelled group next to the knobs, so the
    // four receiver tiles below cannot be mistaken for preset captions.
    const presets = () => within(screen.getByRole("group", { name: "传输预设" }));
    expect(presets().getAllByRole("button")).toHaveLength(3);
    expect(document.querySelector(".coding-tiles")?.querySelectorAll("button")).toHaveLength(0);

    slide("传输高度", "16");
    expect(readout()).toContain("8 × 16 × 3 = 384 / 256");
    expect(document.querySelector(".coding-note.is-bad")).not.toBeNull();

    fireEvent.click(presets().getByRole("button", { name: "16×16×1" }));
    flush();
    expect(readout()).toContain("16 × 16 × 1 = 256 / 256");
    expect(document.querySelector(".coding-note.is-bad")).toBeNull();
    expect(screen.getByText(/还剩 0 比特/)).toBeInTheDocument();

    fireEvent.click(presets().getByRole("button", { name: "8×8×3" }));
    flush();
    expect(readout()).toContain("8 × 8 × 3 = 192 / 256");

    fireEvent.click(presets().getByRole("button", { name: "12×12×1" }));
    flush();
    expect(readout()).toContain("12 × 12 × 1 = 144 / 256");
    // The receiver preview follows the transfer instead of staying at one size.
    expect(screen.getByRole("img", { name: /证-01 的 12×12 接收图/ })).toBeInTheDocument();
  });
});

describe("stage 2 submission payload", () => {
  it("round-trips the same 16×16 mask the panel draws", () => {
    // Guards the page's encode step: the panel edits the mask the judge decodes.
    const mask = badgeToMask(officialBadge());
    const decoded = bitmaskFromBase64(16, 16, bitmaskToBase64(mask))!;
    expect(Array.from(decoded.cells)).toEqual(Array.from(mask.cells));
    expect(bitmaskToBase64(mask).length).toBeLessThanOrEqual(64); // the judge's ceiling
  });
});
