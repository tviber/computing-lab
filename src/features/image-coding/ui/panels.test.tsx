import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { badgeToMask } from "../domain/badge.ts";
import { officialBadge } from "../domain/fixtures.ts";
import { getCodingStage } from "../domain/stages.ts";
import { BitBudgetPanel } from "./BitBudgetPanel.tsx";
import { ColorTerritoryPanel } from "./ColorTerritoryPanel.tsx";
import { ForgeBoardPanel, forgeShortfall } from "./ForgeBoardPanel.tsx";
import { NightWatchPanel } from "./NightWatchPanel.tsx";

const stage1 = getCodingStage(1)!;
const stage2 = getCodingStage(2)!;
const stage3 = getCodingStage(3)!;
const stage5 = getCodingStage(5)!;

describe("NightWatchPanel", () => {
  it("exposes the side as a spinbutton and the receiver grid by name", () => {
    render(() => (
      <NightWatchPanel
        n={12}
        onSelectPair={vi.fn()}
        onSide={vi.fn()}
        selectedPairKey={null}
        stage={stage1}
      />
    ));
    expect(screen.getByRole("spinbutton", { name: "正方形边长 n" })).toHaveValue(12);
    expect(screen.getByRole("button", { name: "接收端看到的 12×12 格子图" })).toBeInTheDocument();
    expect(screen.getByText(/接收端所见 12×12/)).toBeInTheDocument();
  });

  it("lists the colliding pairs at 4×4 and hides them at 12×12", () => {
    const view = render(() => (
      <NightWatchPanel
        n={4}
        onSelectPair={vi.fn()}
        onSide={vi.fn()}
        selectedPairKey={null}
        stage={stage1}
      />
    ));
    expect(document.querySelectorAll(".coding-pair-list li").length).toBeGreaterThan(0);
    expect(document.querySelector(".sample-grid-region")).not.toBeNull();
    view.unmount();

    render(() => (
      <NightWatchPanel
        n={12}
        onSelectPair={vi.fn()}
        onSide={vi.fn()}
        selectedPairKey={null}
        stage={stage1}
      />
    ));
    expect(document.querySelectorAll(".coding-pair-list li").length).toBe(0);
    expect(document.querySelector(".coding-ok")).not.toBeNull();
  });

  it("reports the chosen side upward", () => {
    const onSide = vi.fn();
    render(() => (
      <NightWatchPanel
        n={8}
        onSelectPair={vi.fn()}
        onSide={onSide}
        selectedPairKey={null}
        stage={stage1}
      />
    ));
    fireEvent.input(screen.getByRole("spinbutton", { name: "正方形边长 n" }), {
      target: { value: "10" },
    });
    expect(onSide).toHaveBeenCalledWith(10);
  });

  it("scans every probe, aliasing dip included: 7 sees more cards than 8", () => {
    render(() => (
      <NightWatchPanel
        n={7}
        onSelectPair={vi.fn()}
        onSide={vi.fn()}
        selectedPairKey={null}
        stage={stage1}
      />
    ));
    const rows = Array.from(document.querySelectorAll(".coding-table tbody tr")).map((row) => {
      const cells = Array.from(row.querySelectorAll("th, td")).map((cell) =>
        (cell.textContent ?? "").trim(),
      );
      return { n: Number(cells[0]), identified: Number(cells[2].split("/")[0]) };
    });
    // The probe list *is* the table, in order — the dip has to be visible.
    expect(rows.map((row) => row.n)).toEqual([...stage1.probes]);
    expect(rows.map((row) => row.identified)).toEqual([2, 4, 6, 1, 8, 8, 8]);
    const at = (n: number) => rows.find((row) => row.n === n)!.identified;
    expect(at(8)).toBeLessThan(at(7)); // aliasing: the finer grid is worse
    expect(at(4)).toBeLessThan(at(6)); // coarse grids lose the fine marks
  });
});

describe("ForgeBoardPanel", () => {
  it("reports the painted cell and how far the board is from the official artwork", () => {
    const onToggleCell = vi.fn();
    render(() => (
      <ForgeBoardPanel
        board={badgeToMask(officialBadge())}
        onResetBoard={vi.fn()}
        onToggleCell={onToggleCell}
        stage={stage2}
      />
    ));
    const board = screen.getByRole("grid", { name: "16×16 卡片图画板" });
    expect(board.querySelectorAll('[role="gridcell"]')).toHaveLength(256);
    fireEvent.click(screen.getByRole("gridcell", { name: "格子 3,4" }));
    expect(onToggleCell).toHaveBeenCalledWith(3, 4);
    expect(screen.getByText(/与原图差异：/)).toBeInTheDocument();
  });

  it("says how many cells are still missing before the artwork may be submitted", () => {
    const official = badgeToMask(officialBadge());
    render(() => (
      <ForgeBoardPanel
        board={official}
        onResetBoard={vi.fn()}
        onToggleCell={vi.fn()}
        stage={stage2}
      />
    ));
    // Untouched artwork: the whole requirement is outstanding, and the panel says
    // so in the same words the page puts next to the disabled submit button.
    expect(forgeShortfall(stage2, official)).toBe(8);
    expect(
      document.querySelector(".coding-note.is-bad")?.textContent?.replace(/\s+/g, ""),
    ).toContain("还差8格才能上交");
  });
});

describe("ColorTerritoryPanel", () => {
  it("marks a territory as merged only when two inks share a cartridge", () => {
    const withMagenta = render(() => (
      <ColorTerritoryPanel onToggleToner={vi.fn()} stage={stage3} toners={[0, 1, 2, 7]} />
    ));
    // Merging is normal — the lesson is *which* inks merge. Magenta claims both
    // indigo and rosewood; without magenta they split between blue and red.
    expect(withMagenta.container.textContent).toContain("靛青 与 紫檀");
    expect(withMagenta.container.querySelector(".coding-merged.has-merge")).not.toBeNull();
    // Magenta also swallows the only difference some cards had: the lamp goes
    // red because the receiver can no longer tell those cards apart.
    expect(withMagenta.container.querySelector(".coding-merged.is-collision")).not.toBeNull();
    expect(withMagenta.container.textContent).toContain(
      "接收端已经分不清。有卡片图印出来完全一样。",
    );
    withMagenta.unmount();

    const withoutMagenta = render(() => (
      <ColorTerritoryPanel onToggleToner={vi.fn()} stage={stage3} toners={[0, 1, 2, 6]} />
    ));
    expect(withoutMagenta.container.textContent).not.toContain("靛青 与 紫檀");
    expect(withoutMagenta.container.textContent).toContain("靛青 → 靛蓝");
    expect(withoutMagenta.container.textContent).toContain("紫檀 → 红");
    // Three pairs still share a cartridge, yet every card keeps a distinct
    // shape: the lamp stays amber and says so instead of crying failure.
    expect(withoutMagenta.container.querySelector(".coding-merged.has-merge")).not.toBeNull();
    expect(withoutMagenta.container.querySelector(".coding-merged.is-collision")).toBeNull();
    expect(withoutMagenta.container.textContent).toContain("形状仍可区分");
  });

  it("stops accepting cartridges once the four slots are full", () => {
    render(() => (
      <ColorTerritoryPanel onToggleToner={vi.fn()} stage={stage3} toners={[0, 1, 2, 3]} />
    ));
    const chips = screen.getAllByRole("button", { pressed: false });
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) expect(chip).toBeDisabled();
  });
});

describe("BitBudgetPanel", () => {
  it("shows the multiplication and the remaining budget", () => {
    render(() => (
      <BitBudgetPanel bits={3} height={8} onTransfer={vi.fn()} stage={stage5} width={8} />
    ));
    expect(screen.getByText("192")).toBeInTheDocument();
    expect(screen.getByText(/还剩 64 比特/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "比特预算条" })).toHaveAttribute(
      "aria-valuenow",
      "192",
    );
  });

  it("warns when the transfer is over budget", () => {
    render(() => (
      <BitBudgetPanel bits={3} height={16} onTransfer={vi.fn()} stage={stage5} width={16} />
    ));
    expect(document.querySelector(".coding-note.is-bad")).not.toBeNull();
  });
});
