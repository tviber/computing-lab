import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";

const checkFastPath = fileURLToPath(new URL("./check-fast.mjs", import.meta.url));

describe("check-fast staged mode", () => {
  it("checks the staged file snapshot and ignores unstaged edits and drafts", () => {
    const fixture = createRepository();

    try {
      const sourcePath = join(fixture.root, "src", "source.ts");
      writeFileSync(sourcePath, "export const state = 'staged';\n");
      git(fixture.root, ["add", "src/source.ts"]);
      writeFileSync(sourcePath, "export const state = 'unstaged';\n");
      writeFileSync(join(fixture.root, "src", "draft.ts"), "export const draft = true;\n");

      const result = runCheckFast(fixture);

      assert.equal(result.status, 0, result.stderr);
      assert.equal(readFileSync(sourcePath, "utf8"), "export const state = 'unstaged';\n");
      assert.equal(
        readFileSync(join(fixture.logDirectory, "typecheck.txt"), "utf8"),
        "export const state = 'staged';\n",
      );
      assert.equal(
        readFileSync(join(fixture.logDirectory, "prettier.txt"), "utf8"),
        "export const state = 'staged';\n",
      );
      assert.equal(
        readFileSync(join(fixture.logDirectory, "related.txt"), "utf8"),
        "export const state = 'staged';\n",
      );
      assert.equal(
        readFileSync(join(fixture.root, "src", "draft.ts"), "utf8"),
        "export const draft = true;\n",
      );
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
      rmSync(fixture.logDirectory, { recursive: true, force: true });
    }
  });

  it("skips typecheck for a staged documentation-only change", () => {
    const fixture = createRepository();

    try {
      writeFileSync(join(fixture.root, "README.md"), "staged docs\n");
      git(fixture.root, ["add", "README.md"]);

      const result = runCheckFast(fixture);

      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, "");
      assert.equal(
        readFileSync(join(fixture.logDirectory, "prettier.txt"), "utf8"),
        "staged docs\n",
      );
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
      rmSync(fixture.logDirectory, { recursive: true, force: true });
    }
  });

  it("runs typecheck when a staged source file is deleted", () => {
    const fixture = createRepository();

    try {
      git(fixture.root, ["rm", "src/source.ts"]);

      const result = runCheckFast(fixture);

      assert.equal(result.status, 0, result.stderr);
      assert.equal(readFileSync(join(fixture.logDirectory, "typecheck.txt"), "utf8"), "ran\n");
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
      rmSync(fixture.logDirectory, { recursive: true, force: true });
    }
  });
});

function createRepository() {
  const root = mkdtempSync(join(tmpdir(), "check-fast-repo-"));
  const logDirectory = mkdtempSync(join(tmpdir(), "check-fast-log-"));
  const commandDirectory = join(root, "fake-bin");
  mkdirSync(commandDirectory, { recursive: true });
  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "scripts", "check-fast.mjs"), readFileSync(checkFastPath));
  writeFileSync(join(root, "README.md"), "base docs\n");
  writeFileSync(join(root, "src", "source.ts"), "export const state = 'base';\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "check-fast-fixture" }));
  writeFileSync(join(root, "bun.lock"), "fixture lock\n");

  const fakeBunPath = join(commandDirectory, "bun");
  writeFileSync(
    fakeBunPath,
    `#!/bin/sh
set -eu
script="$2"
shift 2
case "$script" in
  prettier)
    for file do
      case "$file" in
        --*) ;;
        *) cat "$file" > "$CHECK_FAST_LOG/prettier.txt" ;;
      esac
    done
    ;;
  eslint)
    cat src/source.ts > "$CHECK_FAST_LOG/eslint.txt"
    ;;
  typecheck)
    if [ -f src/source.ts ]; then cat src/source.ts > "$CHECK_FAST_LOG/typecheck.txt"; else echo ran > "$CHECK_FAST_LOG/typecheck.txt"; fi
    ;;
  vitest)
    cat src/source.ts > "$CHECK_FAST_LOG/related.txt"
    ;;
esac
`,
  );
  chmodSync(fakeBunPath, 0o755);

  git(root, ["init", "-q"]);
  git(root, ["config", "--local", "user.email", "check-fast-test@example.invalid"]);
  git(root, ["config", "--local", "user.name", "Check Fast Test"]);
  git(root, ["add", "."]);
  git(root, ["-c", "core.hooksPath=/dev/null", "commit", "-qm", "base"]);

  return { root, logDirectory, commandDirectory };
}

function runCheckFast(fixture) {
  return spawnSync("node", [join(fixture.root, "scripts", "check-fast.mjs"), "--staged"], {
    cwd: fixture.root,
    encoding: "utf8",
    env: isolatedGitEnvironment({
      CHECK_FAST_LOG: fixture.logDirectory,
      PATH: `${fixture.commandDirectory}:${process.env.PATH}`,
    }),
  });
}

function git(root, args) {
  execFileSync("git", args, {
    cwd: root,
    stdio: "ignore",
    env: isolatedGitEnvironment(),
  });
}

function isolatedGitEnvironment(overrides = {}) {
  const environment = { ...process.env, ...overrides };
  for (const key of Object.keys(environment)) {
    if (key.startsWith("GIT_")) {
      delete environment[key];
    }
  }
  environment.GIT_CONFIG_GLOBAL = "/dev/null";
  environment.GIT_CONFIG_NOSYSTEM = "1";
  return environment;
}
