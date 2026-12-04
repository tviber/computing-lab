# Computing Lab Engineering Guide

## Runtime

- Use Bun `>=1.4.5 <2.0.0` and `bun install --frozen-lockfile`. CI installs the exact
  version in `.bun-version`; the production release builder pins Bun separately in
  `deploy/reconcile.sh`.
- Keep repository as one Vite package. Do not add workspace packages.
- Run `bun run format:check`, `bun run lint`, `bun run typecheck`, `bun run test:run`,
  `bun run test:meta`, and `bun run build` before handoff.
- Test concurrency is left to the runner: Vitest and Playwright default to the host's own
  core count. Do not reintroduce `maxWorkers` / `workers` caps or per-machine overrides.
- Vitest runs three projects and each declares an explicit `include`; there is no fallback
  `**/*.test.*` glob, so a suite outside these globs silently never runs. New suites go in
  the matching project, inside its glob. The `node` suite imports `node:sqlite`, which a
  jsdom environment cannot bundle, and the two `app` suites that touch `server/` code rely
  on the `node:sqlite` shim aliased in `vitest.config.ts`. Playwright specs
  (`tests/**/*.e2e.ts`) and `deploy/tests/*.sh` run through their own commands, not Vitest.
  - `app` (jsdom): DOM and Solid tests under `src/**/*.test.{ts,tsx}`, excluding pure
    `domain`/`lesson` TypeScript tests and the ESLint meta test.
  - `node` (node runtime): `server/**/*.test.ts`, `scripts/**/*.test.?(c|m)[jt]s?(x)`, and
    pure `src/features/**/{domain,lesson}/**/*.test.ts` tests. The `scripts/` glob mirrors
    Vitest's default pattern so a new `.cjs`/`.mts` suite cannot silently fall outside it.
  - `meta` (node runtime): `src/app/lint-constraints.test.ts`, which exercises ESLint rules.
    It runs separately through `bun run test:meta` and in CI.
- `local/` holds gitignored local-only material. For deployment, start with
  `docs/deployment.md` and `deploy/` and check `local/deploy/` if provisioned.
- Lunch-shift runs Python rules in the shared Pyodide worker; it has no embedding-model dependency.
  `postinstall` syncs the pinned Pyodide runtime into `public/vendor/`.
- `src/features/<lab>/{domain,lesson}` is also loaded by the Node API. Every relative import
  there must carry an explicit `.ts`/`.tsx` extension; ESLint and `tsconfig.server.json`
  (`NodeNext`) enforce this before it can fail at runtime.

## Boundaries

- `src/app` owns routing and page composition.
- `src/features/<lab>/domain` owns lesson calculations and fixtures.
- `src/features/<lab>/ui` owns lab-specific composition.
- `src/shared/{auth,api,layout,lab}` owns only infrastructure with a live consumer; lesson
  semantics do not belong in shared code.
- Do not import from `talk-polish-ai`; this repository stays independently deployable.

## Frontend layout and visual consistency

- Use `AppPageLayout` and `AppTopbar` from `src/shared/layout` for full-page screens, including access-denied and error states. Keep shared navigation and account behavior in this layout instead of recreating it in page components.
- `AppTopbar` provides “返回首页” by default. Hide it only on the home route with `showHomeLink: false`; do not add duplicate home links in individual page topbars or content actions.
- Keep page gutters and alignment based on shared `.page-content` and `--page-gutter` / `--page-max` tokens. Avoid outer page padding or margins that offset one page from the shared header and other pages. Page-specific content widths are fine when intentional.
- Keep cards in the same collection visually consistent in width and height across breakpoints. Use the grid for equal tracks; avoid one-off spans unless hierarchy explicitly requires them.
- Do not add thick, dark-purple focus outlines globally. Text inputs and textareas may use the existing thin, light-purple focus border.
- Use the shared `.field-select` wrapper for labeled selects so every menu keeps the same custom chevron, `--border-strong` outline, radius, typography, and thin focus border. Do not leave raw selects with the browser’s default bevel or bright focus ring.
- Keep compact expression builders and similar utility controls bounded rather than letting a short value stretch across an entire panel. Use a stable label-above-control rhythm, align controls to the start of their grid cell, and reserve full-width fields for forms that need them.
- Use a restrained control size: normally 36–38px for compact lab tools, 42px for form fields, and at least 44px on coarse pointers. Keep labels secondary and values primary, with spacing and radii from the shared tokens.

## Teaching model

Prefer explicit formulas and observable state. A scenario may be encoded in the URL so a teacher can share a reproducible experiment. Validate and clamp user-controlled values at the domain boundary.

## Verification

- During implementation, use the narrowest relevant tests and changed-file lint/format checks. Run typecheck when types or contracts change, or when the feature is complete.
- For the Agent edit/repair loop, use `bun run check:fast` to check changed files, run the
  incremental typecheck, and execute related Vitest suites. Use `bun run test:related -- <files>`
  when only related tests are needed. Run `bun run test:meta` when changing ESLint constraints.
- The pre-commit hook runs `bun run check:fast -- --staged` against the staged snapshot.
  Ordinary `check:fast` checks working-tree edits and untracked files.
- Keep the full test suite, build, and Playwright out of the edit/repair loop. Fix issues with focused feedback first; do not repeat a passing expensive check unless relevant code changed afterward.
- After focused checks pass, run `bun run format:check`, `bun run lint`, `bun run typecheck`,
  `bun run test:run`, `bun run test:meta`, and `bun run build`. Stop on crashes or sustained hangs.
- For changes to browser routes, authentication, API/persistence boundaries, or complete user flows, run one relevant Playwright spec after build. Reserve the full `bun run test:e2e` suite for CI, release validation, or an explicit request.

## Commits and pull requests

- Write Conventional Commits (`type(scope): subject`); `commitlint` runs in the
  `commit-msg` hook (`bun run hooks:install`) and in CI. Keep the type and scope in
  English and use one language within a subject.
- Branch from `staging` and open PRs against `staging`. `main` and `staging` are
  protected: no direct pushes, required CI checks, and no force pushes.
  See `docs/branch-protection.md`.
- Do not commit model weights, checkpoints, or other large binaries.
  `bun run check:large-files` rejects tracked files over 2 MiB; see
  `docs/repository-hygiene.md`.
