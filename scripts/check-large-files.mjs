#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import path from "node:path";

const DEFAULT_LIMIT_BYTES = 2 * 1024 * 1024;
const limit = Number(process.env.LARGE_FILE_LIMIT_BYTES ?? DEFAULT_LIMIT_BYTES);

if (!Number.isFinite(limit) || limit <= 0) {
  console.error("LARGE_FILE_LIMIT_BYTES must be a positive number of bytes.");
  process.exit(2);
}

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();
const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter(Boolean);

const oversized = [];
for (const file of files) {
  const size = statSync(path.join(root, file)).size;
  if (size > limit) oversized.push({ file, size });
}

if (oversized.length === 0) {
  console.log(`No tracked file exceeds ${(limit / 1024 / 1024).toFixed(1)} MiB.`);
  process.exit(0);
}

oversized.sort((a, b) => b.size - a.size);
console.error(
  `Tracked files must stay under ${(limit / 1024 / 1024).toFixed(1)} MiB. ` +
    "Publish large assets as release assets or from external storage instead:",
);
for (const { file, size } of oversized) {
  console.error(`  ${(size / 1024 / 1024).toFixed(1)} MiB  ${file}`);
}
process.exit(1);
