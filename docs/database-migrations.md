# Database migrations

The classroom API stores its data in SQLite. `server/db/schema.sql` is the
current schema, and `server/db/migrations.ts` owns every upgrade that an
existing database may need.

## Support boundary

- A brand-new database starts empty (`user_version = 0`) and is created from
  `schema.sql` in one transaction.
- This build supports in-place upgrades from every released schema version
  **v1 through v31**.
- A database newer than the running build is rejected before any migration
  runs. Deploy the matching API build instead of opening it with an older one.
- Upgrades remain one `BEGIN IMMEDIATE` transaction. A failed step rolls back
  both its schema/data changes and the `user_version` stamp.

The support boundary is deliberately conservative. Historical steps for the
CPU, lunch-shift, and logistic-regression resets are retained even though they
look repetitive: released databases may still sit at any of those versions,
and deleting a step would change the final state of a supported upgrade.

**No migration may be deleted, merged, or squashed without an explicit
maintainer decision about the oldest production database that must still
upgrade.** The current policy keeps every v1-v31 path intact.

## History map

| Versions | What changed                                                                            |
| -------- | --------------------------------------------------------------------------------------- |
| v2-v9    | Core persistence, roles, task sheets, lab visibility, and early lab records             |
| v10-v24  | CPU, lunch-shift, decoding, and ML curriculum rewrites, including targeted stage resets |
| v25-v27  | Decoding workbench rebuilds and the stage-6 BMP contract change                         |
| v28-v29  | Logistic-regression curriculum rewrite and staged derivation Bonus                      |
| v30      | Teaching-effectiveness fields and hint events                                           |
| v31      | Calculator first stage reduced to a single wire lesson                                  |

The reset-heavy middle range stays in source because a production database can
still begin at any of those versions. The step comments record why each reset
was necessary; new curriculum work should prefer mapping old data when a
faithful mapping exists.

## Layout

- `server/db/schema.sql` is the complete schema for a new database.
- `server/db/migrations.ts` exports `SCHEMA_VERSION` and the ordered
  `MIGRATION_STEPS` manifest.
- Each step has a `targetVersion` and an `apply` function that upgrades from
  the preceding version.
- `server/db/client.ts` only validates the version, runs the steps inside one
  transaction, and stamps the final version.
- `server/db/json.ts` holds column parsing helpers shared by runtime code and
  migrations, avoiding a cycle through `client.ts`.

## Adding a migration

1. Make the additive change in `schema.sql` so a new database is current.
2. Bump `SCHEMA_VERSION` by one.
3. Append exactly one step with the new `targetVersion` and an idempotent
   `apply` function. Use `IF NOT EXISTS` or the `hasColumn` guard for DDL that
   may already have landed in a half-migrated database.
4. Preserve user, class, task-sheet, and unaffected-lab data. Keep table
   rebuilds and JSON rewrites deterministic.
5. Add a focused upgrade test in `server/db/client.test.ts`. The versioned
   matrix automatically covers every version from
   `MIN_SUPPORTED_SCHEMA_VERSION` through `SCHEMA_VERSION`; add a dedicated
   fixture when a step moves or deletes data.
6. Update this document if the support boundary or reset policy changes.

Resetting a lab's progress is allowed only when its stored stage indices or
draft payload no longer have a faithful mapping. Record the reason in the step
comment and test both the affected lab and an unaffected lab. If a mapping is
possible, migrate the data instead of discarding it.

## Decoding workbench upgrades (v25-v27)

Stages 1–3 retain compatible word, sentence and 24-bit BMP contracts. The seeded
word and sentence are unchanged; the cat glyph changed within the same 8×8 BMP
format. Their passes, submissions, drafts and draft revisions are retained;
retired `conceptAnswers` are removed from those drafts. Historical submissions
keep their original artefact and grading record.

Stages 4–6 have incompatible artefacts: the blind files now include audio,
hidden text uses red-channel least-significant bits, and the repair stage
returns three images instead of one. The migration removes their passes,
drafts, draft revisions and submissions. It recomputes `current_stage` as the
first unpassed stage among 1–3, or stage 4 when all three were passed.

Every decoding project's generation increases once, so an old open tab cannot
restore an incompatible draft or judge against the previous contract. Other
labs and classroom/account records are unchanged. The showcase applies the
same reconciliation using `decodingRulesVersion`, before either loading or
writing the local project; new local projects start at the current version
with generation 0.

The second decoding rebuild (v26) changes every remaining stage contract:
stage 1 now uses a non-zero Caesar shift and a known-plaintext crib, stage 2
adds leading noise bits and all four grouping widths, stage 3 randomizes the
BMP pixel offset and starts from neutral controls, stage 5 hides the message
in a seeded RGB channel, and stage 6 adds captured stdout plus per-cat repair
diagnostics. No old pass or draft can be judged faithfully, so v26 resets all
decoding passed stages, drafts, revisions and submissions and increments the
project generation once. The showcase uses `decodingRulesVersion: 2` for the
same full reset.

The v27 stage-6 rebuild replaces 4-byte stride padding with the extended BMP
pixel offset already taught in stage 3. The three cats now use standard 8×8
images; only stage 6's pass, submissions and draft become stale. The server
removes that pass/submission/draft and advances the project generation for
affected projects while preserving stages 1–5. The showcase performs the same
targeted reset by moving `decodingRulesVersion` from 2 to 3.

## Logistic-regression staged bonus (v29)

The four-stage spam-defence mainline keeps its contracts and progress. The
single optional derivation stage is split into three sequential levels: the
likelihood product, log-likelihood/BCE, and chain rule. The old one-screen
`DerivationDraft` cannot be judged against any of the new level drafts, so v29
removes the old stage-5 pass, its draft/revision and all optional-stage
submissions. Core stages 1–4, their drafts/revisions/submissions and
`currentStage` at the first unfinished core stage are preserved. Every
logistic-regression project generation increases so a stale open tab cannot
restore the old derivation draft.

## Teaching-effectiveness record (v30)

The v30 step is additive. `submissions` gains `attempt_no` and `kc_evidence`;
`hint_events` records each opened hint level separately. Existing submissions
are backfilled with their within-stage attempt ordinal, so no project progress,
draft, submission artefact or account record is removed.

## Calculator single-wire first stage (v31)

Calculator stage 1 used to hold a four-page basic-gates lesson inside one
stage: wire, NOT, AND, and OR. The lesson is now a single wire task, so the
stored page graphs for NOT, AND, and OR have no replacement contract.

The migration keeps the wire page from each stage-1 draft when it exists and
drops the `lesson` wrapper and the retired pages. Multi-page stage-1
submissions are deleted because their scores and test summaries include the
retired pages; legacy plain-wire stage-1 submissions remain valid. Passed
stages, `current_stage`, stage-2+ drafts, hint events, and every other lab are
unchanged. Projects whose stage-1 draft carried a lesson get one generation
bump so an old open tab cannot restore the retired pages.

## Verification

Run the focused database checks while editing:

```sh
node node_modules/vitest/vitest.mjs run server/db/client.test.ts server/db/migrations.test.ts
```

Before handoff, run the normal typecheck and full unit suite. The migration
tests assert the final `user_version`, required tables/indexes, representative
data transformations, rollback behavior, and rejection of newer schemas.
