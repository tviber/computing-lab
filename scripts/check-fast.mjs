import { existsSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";

const changedFiles = new Set([
  ...gitFiles(["diff", "--name-only", "-z", "HEAD"]),
  ...gitFiles(["ls-files", "--others", "--exclude-standard", "-z"]),
]);

const prettierExtensions = new Set([
  ".css",
  ".html",
  ".js",
  ".jsx",
  ".json",
  ".jsonc",
  ".md",
  ".mjs",
  ".scss",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
]);
const eslintExtensions = new Set([".js", ".jsx", ".mjs", ".ts", ".tsx"]);
const relatedExtensions = new Set([".js", ".jsx", ".mjs", ".ts", ".tsx"]);
const prettierFiles = filterExtensions(changedFiles, prettierExtensions);
const eslintFiles = filterExtensions(changedFiles, eslintExtensions);
const relatedFiles = filterExtensions(changedFiles, relatedExtensions);

if (prettierFiles.length > 0) {
  run("bun", ["run", "prettier", "--check", ...prettierFiles]);
}

if (eslintFiles.length > 0) {
  run("bun", [
    "run",
    "eslint",
    "--cache",
    "--cache-location",
    ".eslintcache",
    "--no-warn-ignored",
    ...eslintFiles,
  ]);
}

run("bun", ["run", "typecheck"]);

if (relatedFiles.length > 0) {
  run("bun", [
    "run",
    "vitest",
    "related",
    "--run",
    "--reporter=dot",
    "--silent=passed-only",
    "--bail=3",
    ...relatedFiles,
  ]);
}

if (changedFiles.has("eslint.config.js")) {
  run("bun", [
    "run",
    "vitest",
    "run",
    "--project",
    "meta",
    "--reporter=dot",
    "--silent=passed-only",
    "--bail=3",
  ]);
}

function gitFiles(args) {
  const output = execFileSync("git", args, { encoding: "utf8" });
  return output.split("\0").filter(Boolean);
}

function filterExtensions(files, extensions) {
  return [...files].filter(
    (file) => existsSync(file) && extensions.has(file.slice(file.lastIndexOf("."))),
  );
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
