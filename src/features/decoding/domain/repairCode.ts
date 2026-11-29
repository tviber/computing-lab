/** The stage-6 decoder template and its three choice-only code slots. */

export type RepairSlotId = "offset" | "channels" | "flip";

export type RepairSlotDef = Readonly<{
  id: RepairSlotId;
  label: string;
  defaultValue: string;
  options: readonly Readonly<{ value: string; label?: string }>[];
}>;

export const REPAIR_CODE_SLOTS: readonly RepairSlotDef[] = [
  {
    id: "offset",
    label: "像素起点",
    defaultValue: "54",
    options: [
      { value: "54" },
      { value: "read_int(data, 10)" },
      { value: "read_int(data, 18)" },
      { value: "0" },
    ],
  },
  {
    id: "channels",
    label: "通道顺序",
    defaultValue: "[b, g, r]",
    options: [
      { value: "[b, g, r]" },
      { value: "[r, g, b]" },
      { value: "[g, b, r]" },
      { value: "[r, b, g]" },
    ],
  },
  {
    id: "flip",
    label: "是否翻行",
    defaultValue: "True",
    options: [
      { value: "True" },
      { value: "False" },
      { value: "signed_height > 0" },
      { value: "signed_height < 0" },
    ],
  },
];

export type RepairSlotValues = Record<RepairSlotId, string>;

export function defaultRepairSlotValues(): RepairSlotValues {
  return {
    offset: REPAIR_CODE_SLOTS[0].defaultValue,
    channels: REPAIR_CODE_SLOTS[1].defaultValue,
    flip: REPAIR_CODE_SLOTS[2].defaultValue,
  };
}

function optionFor(id: RepairSlotId): readonly Readonly<{ value: string; label?: string }>[] {
  return REPAIR_CODE_SLOTS.find((slot) => slot.id === id)?.options ?? [];
}

function chosen(values: RepairSlotValues, id: RepairSlotId): string {
  const value = values[id];
  return optionFor(id).some((option) => option.value === value)
    ? value
    : REPAIR_CODE_SLOTS.find((slot) => slot.id === id)!.defaultValue;
}

/** Assemble the real, runnable Python source from the three selected chips. */
export function buildRepairCode(values: RepairSlotValues): string {
  const offset = chosen(values, "offset");
  const channels = chosen(values, "channels");
  const flip = chosen(values, "flip");
  return `def decode(data):
    width = read_int(data, 18)
    signed_height = read_int(data, 22, signed=True)
    height = abs(signed_height)

    offset = ${offset}

    pixels = []
    for y in range(height):
        row = []
        for x in range(width):
            i = offset + (y * width + x) * 3
            b, g, r = data[i:i + 3]
            row.append(${channels})
        pixels.append(row)

    if ${flip}:
        pixels.reverse()
    return pixels
`;
}

/** Restore chip choices only when the draft is exactly this generated template. */
export function repairSlotValuesFromCode(code: string): RepairSlotValues | null {
  const normalized = code.replace(/\r\n/g, "\n").trimEnd();
  const offsetOptions = optionFor("offset");
  const channelOptions = optionFor("channels");
  const flipOptions = optionFor("flip");
  for (const offset of offsetOptions) {
    for (const channels of channelOptions) {
      for (const flip of flipOptions) {
        const values = { offset: offset.value, channels: channels.value, flip: flip.value };
        if (buildRepairCode(values).trimEnd() === normalized) return values;
      }
    }
  }
  return null;
}
