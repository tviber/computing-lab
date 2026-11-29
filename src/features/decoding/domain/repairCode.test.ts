import { describe, expect, it } from "vitest";
import {
  buildRepairCode,
  defaultRepairSlotValues,
  REPAIR_CODE_SLOTS,
  repairSlotValuesFromCode,
} from "./repairCode.ts";
import { getDecodingStage } from "./stages.ts";

describe("repair code slots", () => {
  it("keeps three explicit chips in offset, channels, flip order", () => {
    expect(REPAIR_CODE_SLOTS.map((slot) => slot.id)).toEqual(["offset", "channels", "flip"]);
    expect(REPAIR_CODE_SLOTS.map((slot) => slot.defaultValue)).toEqual(["54", "[b, g, r]", "True"]);
    expect(REPAIR_CODE_SLOTS[0].options.map((option) => option.value)).toContain(
      "read_int(data, 10)",
    );
    expect(REPAIR_CODE_SLOTS[1].options.map((option) => option.value)).toContain("[r, g, b]");
    expect(REPAIR_CODE_SLOTS[2].options.map((option) => option.value)).toContain(
      "signed_height > 0",
    );
  });

  it("assembles readable Python with exactly three replaceable slot lines", () => {
    const code = buildRepairCode({
      offset: "read_int(data, 10)",
      channels: "[r, g, b]",
      flip: "signed_height > 0",
    });
    expect(code).toContain("    offset = read_int(data, 10)\n");
    expect(code).toContain("            row.append([r, g, b])\n");
    expect(code).toContain("    if signed_height > 0:\n");
    expect(code).not.toContain("stride");
    expect(code).not.toContain("int.from_bytes");
  });

  it("roundtrips a generated template and rejects free-edited code", () => {
    const values = {
      offset: "read_int(data, 10)",
      channels: "[r, g, b]",
      flip: "signed_height > 0",
    };
    expect(repairSlotValuesFromCode(buildRepairCode(values))).toEqual(values);
    expect(repairSlotValuesFromCode(`${buildRepairCode(values)}# edited\n`)).toBeNull();
  });

  it("starts stage 6 from the intentionally broken chips", () => {
    const stage = getDecodingStage(6)!;
    expect(stage.starterCode).toBe(buildRepairCode(defaultRepairSlotValues()));
    expect(stage.clue).toContain("修对一处");
    expect(stage.hint).not.toMatch(/stride|4 字节|行步长/);
  });
});
