export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "type-enum": [
      2,
      "always",
      [
        "feat",
        "fix",
        "docs",
        "style",
        "refactor",
        "perf",
        "test",
        "build",
        "ci",
        "chore",
        "revert",
      ],
    ],
    "header-max-length": [2, "always", 100],
    "subject-max-length": [2, "always", 72],
    // Chinese subjects are full sentences; sentence-case and full stop do not apply.
    "subject-case": [0],
    "subject-full-stop": [0],
    "body-max-line-length": [0],
    "footer-max-line-length": [0],
  },
};
