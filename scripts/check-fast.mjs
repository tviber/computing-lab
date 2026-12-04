import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const stagedMode = process.argv.includes("--staged");

if (stagedMode) {
  const stagedFiles = gitFiles(sourceRoot, [
    "diff",
    "--cached",
    "--name-only",
    "--diff-filter=ACMRD",
    "-z",
  ]);
  if (stagedFiles.length === 0) {
    process.exit(0);
  }

  const snapshot = createStagedSnapshot(sourceRoot);
  try {
    runChecks(snapshot, stagedFiles);
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }
} else {
  const changedFiles = [
    ...gitFiles(sourceRoot, ["diff", "--name-only", "-z", "HEAD"]),
    ...gitFiles(sourceRoot, ["ls-files", "--others", "--exclude-standard", "-z"]),
  ];
  runChecks(sourceRoot, changedFiles);
}

function runChecks(root, changedFiles) {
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
  const codeExtensions = new Set([".cjs", ".cts", ".js", ".jsx", ".mjs", ".mts", ".ts", ".tsx"]);
  const files = new Set(changedFiles);
  const prettierFiles = filterFiles(root, files, prettierExtensions);
  const eslintFiles = filterFiles(root, files, eslintExtensions);
  const relatedFiles = filterFiles(root, files, codeExtensions);

  if (prettierFiles.length > 0) {
    run(root, "bun", ["run", "prettier", "--check", ...prettierFiles]);
  }

  if (eslintFiles.length > 0) {
    run(root, "bun", [
      "run",
      "eslint",
      "--cache",
      "--cache-location",
      ".eslintcache",
      "--no-warn-ignored",
      ...eslintFiles,
    ]);
  }

  if (shouldTypecheck(files)) {
    run(root, "bun", ["run", "typecheck"]);
  }

  if (relatedFiles.length > 0) {
    run(root, "bun", [
      "run",
      "vitest",
      "related",
      "--run",
      "--reporter=dot",
      "--silent=passed-only",
      "--bail=3",
      "--passWithNoTests",
      ...relatedFiles,
    ]);
  }

  if (files.has("eslint.config.js")) {
    run(root, "bun", [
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
}

function createStagedSnapshot(root) {
  const snapshot = mkdtempSync(join(tmpdir(), "computing-lab-check-fast-"));
  try {
    execFileSync("git", ["checkout-index", "--all", "--prefix", `${snapshot}/`], {
      cwd: root,
      stdio: "ignore",
    });

    linkInstalledModules(root, snapshot);
    linkDirectory(join(root, "public", "vendor"), join(snapshot, "public", "vendor"));

    return snapshot;
  } catch (error) {
    rmSync(snapshot, { recursive: true, force: true });
    throw error;
  }
}

function linkInstalledModules(root, snapshot) {
  const source = join(root, "node_modules");
  const destination = join(snapshot, "node_modules");
  mkdirSync(destination, { recursive: true });
  if (!existsSync(source)) {
    mkdirSync(join(destination, ".tmp"), { recursive: true });
    return;
  }

  for (const name of readdirSync(source)) {
    if (name === ".tmp" || name.startsWith(".vite") || name === ".vitest-cache") {
      continue;
    }

    const entry = join(source, name);
    const target = join(destination, name);
    const entryInfo = lstatSync(entry);
    if (entryInfo.isSymbolicLink()) {
      symlinkSync(resolve(entry), target, process.platform === "win32" ? "junction" : "dir");
    } else {
      symlinkSync(entry, target, entryInfo.isDirectory() ? "dir" : "file");
    }
  }

  mkdirSync(join(destination, ".tmp"), { recursive: true });
}

function linkDirectory(source, destination) {
  if (!existsSync(source) || existsSync(destination)) {
    return;
  }

  symlinkSync(source, destination, process.platform === "win32" ? "junction" : "dir");
}

function shouldTypecheck(files) {
  for (const file of files) {
    if (/\.(?:cjs|cts|js|jsx|mjs|mts|ts|tsx)$/.test(file)) {
      return true;
    }
    if (file === "package.json" || file === "bun.lock" || /^tsconfig(?:\..+)?\.json$/.test(file)) {
      return true;
    }
  }
  return false;
}

function gitFiles(root, args) {
  const output = execFileSync("git", args, { cwd: root, encoding: "utf8" });
  return output.split("\0").filter(Boolean);
}

function filterFiles(root, files, extensions) {
  return [...files].filter((file) => {
    const filePath = join(root, file);
    return existsSync(filePath) && extensions.has(file.slice(file.lastIndexOf(".")));
  });
}

function run(root, command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
