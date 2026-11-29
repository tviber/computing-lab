/** The stage-5 code template and its single replaceable channel slot. */

export type ExtractionChannel = 0 | 1 | 2;

export type ExtractionChannelDef = Readonly<{
  index: ExtractionChannel;
  label: "R" | "G" | "B";
  name: string;
}>;

export const EXTRACTION_CHANNELS: readonly ExtractionChannelDef[] = [
  { index: 0, label: "R", name: "红色通道" },
  { index: 1, label: "G", name: "绿色通道" },
  { index: 2, label: "B", name: "蓝色通道" },
];

export function isExtractionChannel(value: unknown): value is ExtractionChannel {
  return value === 0 || value === 1 || value === 2;
}

/** Assemble the real Python source from the channel chip selected by the learner. */
export function buildExtractionCode(channel: ExtractionChannel): string {
  return `def decode(data):
    pixels = decode_bmp(data)
    bits = [pixel[${channel}] & 1 for row in pixels for pixel in row]
    values = []
    for i in range(0, len(bits), 8):
        value = 0
        for bit in bits[i:i + 8]:
            value = value * 2 + bit
        values.append(value)
    length = values[0]
    return "".join(chr(value) for value in values[1:1 + length])
`;
}

/** Read the chip choice back from a saved draft, accepting only the generated template. */
export function extractionChannelFromCode(code: string): ExtractionChannel | null {
  const match = /pixel\s*\[\s*([012])\s*\]\s*&\s*1/.exec(code);
  if (!match) return null;
  const channel = Number(match[1]);
  return isExtractionChannel(channel) && buildExtractionCode(channel).trimEnd() === code.trimEnd()
    ? channel
    : null;
}
