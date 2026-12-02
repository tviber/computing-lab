export const STOVE_SHORTCUTS = [
  "if urgent:",
  "if stove_b_free:",
  "if cook <= 3:",
  'return "B"',
  'return "A"',
  'return "wait"',
] as const;

export const PRIORITY_SHORTCUTS = [
  "if urgent:",
  "if wait >= 10:",
  "if cook <= 3:",
  "return 10",
  "return 100",
  "return 0",
] as const;
