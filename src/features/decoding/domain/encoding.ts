export function encodeText(text: string): number[] {
  return [...text].map((ch) => ch.charCodeAt(0));
}

export function decodeText(codes: readonly number[]): string {
  return codes.map((c) => String.fromCharCode(c)).join("");
}

export function byteToBits(byte: number): string {
  return byte.toString(2).padStart(8, "0");
}

export function bitsToByte(bits: string): number {
  return Number.parseInt(bits, 2);
}

export function bytesToBitGroups(bytes: readonly number[]): string[] {
  return bytes.map(byteToBits);
}

export const CIPHER_NOTES: readonly string[] = [
  "LAB SIGNAL",
  "LAB CIPHER",
  "LAB RECORD",
  "LAB ACCESS",
  "LAB BEACON",
  "LAB MEMORY",
  "LAB SERVER",
  "LAB SENSOR",
];

export const SENTENCES: readonly string[] = [
  "DATA NEEDS RULES",
  "BITS TELL SECRETS",
  "BYTES ARE NOT MAGIC",
  "SAME BITS NEW LOOK",
  "RULES MAKE MEANING",
  "MEANING NEEDS RULES",
  "READ THE HEADER",
  "FILES TALK TOO",
  "DECODE ME PLEASE",
  "NUMBERS BECOME WORDS",
  "HELLO DECODER",
  "PIXELS ARE NUMBERS",
  "A BYTE IS EIGHT BITS",
  "CONTEXT IS THE KEY",
  "INTERPRET NOT GUESS",
  "FORMAT IS A PROMISE",
  "MAGIC IS JUST RULES",
  "LOOK BEFORE DECODING",
  "BYTES IN ORDER",
  "CHARS ARE JUST CODES",
  "TABLES ARE CONTRACTS",
  "FILES HAVE HEADERS",
  "SIGNATURE SAYS TYPE",
  "THE DECODER DECIDES",
  "RAW DATA IS SILENT",
  "RULES HOLD MEANING",
  "NUMBERS NEED A KEY",
  "A CODE IS A BRIDGE",
  "READING IS DECODING",
  "SAME BYTES TWO LIVES",
  "NO RULES NO MESSAGE",
  "THE TABLE IS THE KEY",
  "DATA PLUS DECODER",
  "INTERPRET WITH CARE",
  "BYTES CARRY NO LABEL",
  "HEADERS SHOW THE WAY",
  "A FILE SPEAKS IN CODE",
  "CODES BECOME LETTERS",
  "EACH BYTE HAS A ROLE",
  "TRUST THE DECODER",
];
