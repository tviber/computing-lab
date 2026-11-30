export type ByteDetail = {
  value: number;
  offset?: number;
  label?: string;
  context?: string;
};

export function byteBinary(value: number): string {
  return (value & 0xff).toString(2).padStart(8, "0");
}

export function byteHex(value: number): string {
  return (value & 0xff).toString(16).toUpperCase().padStart(2, "0");
}

export function byteText(value: number): string {
  return value >= 32 && value <= 126 ? String.fromCharCode(value) : "·";
}

export function isBytePrintable(value: number): boolean {
  return value >= 32 && value <= 126;
}
