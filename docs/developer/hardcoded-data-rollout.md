# Hard-Coded Data Rollout

> **Context as of 2026-12-03.** This runbook covers the additive release that moves the audited hard-coded domain data into Convex tables. It is written for the deployment operator: read it before authorising a merge, and follow it in order during a release. The audit it acts on is [hardcoded-data-audit.md](./hardcoded-data-audit.md).

## Baseline

The audit baseline is commit `e9d167d`. Every seed value in this release was copied from the source at that commit, so the baseline is the reference for what "correct" means.

The frozen seed snapshot lives at `services/backend/convex/migrationData/auditedDataV1.ts`. It is read only by the seed migrations. Runtime code must never import it: the webapp and the operator surfaces read Convex tables, never the snapshot.

The bootstrap anchor is the single `referenceDataBootstrap` row whose `key` field is `audited-data-v1`. Its `completed` array is the only marker of durable progress. The migration runner's own status is a failure signal, never a completion signal: a runner can report success for work it queued but did not finish, and a runner that never ran says nothing about the data.

The seed has nine groups, run in this order:

1. `candidates`
2. `age-groups`
3. `directory-labels`
4. `anonymous-name-words`
5. `signup-settings`
6. `programme-schedule`
7. `app-version`
8. `review-questions`
9. `programme-content`

A group's rows and its anchor marker are written in one transaction. A marker therefore cannot outlive its data, and a failed group leaves no marker behind.

The candidate group is stricter than the rest, because a candidate list is the one surface an
operator may already have edited by hand. It accepts the frozen snapshot and nothing else: it fails
on a snapshotted row that differs, and it fails if any candidate row outside the snapshot exists when
the group completes. A candidate row created before the release therefore blocks the first seed until
it is removed or brought in line with the snapshot. Rows created after the group completes are safe —
the marker makes the group an early return on every later run. The other fixed-catalogue groups apply
the same rule: matching rows are accepted, an unexpected row fails the group.

## Release shape

PR 1 is additive. It adds schema, tables, seeds and operator reads. It deletes no literal and switches no web consumer: every page continues to render from the code it renders from today.

PR 2 is the cutover. It switches the web consumers onto the tables and deletes the literals.

The frontend release is gated before the production merge for a specific reason. The backend is deployed by `.github/workflows/deploy-prod.yml` on a push to `master` that touches `services/backend/**`; that job deploys the backend and then runs the migrations. The frontend is released separately. A merge therefore deploys and seeds the backend before any browser has exercised the cutover. Do not cut the webapp over until the seed is verified complete and the deployment is confirmed to be the one the frontend talks to.

## Commands

`pnpm migrate` seeds and polls. Run it while `pnpm dev` is already running locally; no dev server restart is required. It writes the anchor first, runs every group, then polls the status query at a 2-second interval for up to 5 minutes. It is idempotent: a completed group is an early return, so a re-run preserves operator edits made after seeding.

`bun scripts/migrate.ts --verify-reference-seed` is the status-only check. It reads the status query once, runs no migration and writes nothing, so it is safe immediately before a deploy. It exits `0` only when every group is complete and no group failed. It exits nonzero for a missing anchor, a partial seed or a failed group, with a fixed diagnostic that names only the group.

In CI, with a deploy key present:

- seed with `pnpm --filter @workspace/backend run migrate`;
- verify with `bun scripts/migrate.ts --verify-reference-seed`, only in the approved CI context or on an operator machine, using the same key and the same deployment;
- the production workflow runs that same verify command as a step before the Convex deploy, with the same key.

The presence of a deploy key decides the target: no deploy key means the local development deployment, a deploy key present means the production deployment. Never print a key or a URL in a log, a PR body or a ticket.

Failure semantics: progress is durable. When a group fails, the diagnostic names the group, the anchor keeps every earlier group complete, and the failing group rolls back entirely. Fix the diagnosed cause and re-run. Never reset or drop tables to recover.

## Phase dependencies

P1–P5 form PR 1, in order:

- P1 — dashboard end-to-end prerequisite.
- P2 — candidate golden path and the first seed.
- P3 — fixed settings expansion.
- P4 — versioned content and operator inspection.
- P5 — this readiness checkpoint.

P5 depends on P4.

P6 opens PR 2 with the status-only pre-deploy guard. P7 (programme and review cutover) and P8 (auth and admin cutover) run in parallel after P6. P9 joins them for integrated parity and delivery.

PR 2 must not start from an unverified seed.

## Readiness checks

A reader performs these state checks; they are not data dumps.

- The anchor names all nine groups in its `completed` array.
- The status query reports an empty `failed` list and an empty `pending` list.
- The write gate, `JCEP_REFERENCE_WRITES_ENABLED`, is off unless an operator has enabled it for a sanctioned write session.
- Every read surface returns the documented shape; the next section lists the surfaces and what to expect.
- The standing generality limit in [Known generality limits](#known-generality-limits) still holds.

## Per-surface acceptance checks

Run each operator read from the repository root. The CLI reads the development deployment with `--dev`; a production read uses the default target once it is configured.

| Surface                | Operator read (CLI)                                   | Expected observable                                                                                                                                                                                                       | Web route                   |
| ---------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `programme-candidates` | `pnpm -s jcep programme-candidates list --dev --json` | 32 active candidates; page two batches with `--batch <yyyy>`. The batch queries `listCandidateBatches` / `listCandidatesByBatch` report batches `2027`, `2026`, `2025`, `2024` with active counts `13` / `5` / `6` / `8`. | `/app/programme-candidates` |
| `age-groups`           | `pnpm -s jcep age-groups list --dev --json`           | `RK`, `DR`, `AR`, `ER` in protocol order, each with a review label and an application description.                                                                                                                        | `/apply`                    |
| `review-questions`     | `pnpm -s jcep review-questions list --dev --json`     | One published bank, id `1:1`: schema version `1`, generation `1`, ten prompts across three sections.                                                                                                                      | review form routes          |
| `directory-labels`     | `pnpm -s jcep directory-labels list --dev --json`     | Three role presets, then two user types, in that order.                                                                                                                                                                   | `/app/admin/users`          |
| `anonymous-name-words` | `pnpm -s jcep anonymous-name-words list --dev --json` | Two non-empty pools, one of adjectives and one of nouns.                                                                                                                                                                  | login                       |
| `signup-settings`      | `pnpm -s jcep signup-settings list --dev --json`      | The effective method list is exactly `[self]`.                                                                                                                                                                            | `/signup/invite`            |
| `programme-schedule`   | `pnpm -s jcep programme-schedule list --dev --json`   | One schedule row with a title, a description and a link; the link is stored as data and rendered as an external destination.                                                                                              | `/app`                      |
| `programme-content`    | `pnpm -s jcep programme-content list --dev --json`    | One published revision, generation `1`: the 2025 heading, the motto, the pledge, eight ordered Code entries and the acknowledgement.                                                                                      | `/apply`                    |
| `app-version`          | `pnpm -s jcep app-version list --dev --json`          | Exactly one effective version.                                                                                                                                                                                            | app metadata                |
| `rotations`            | `pnpm -s jcep rotations list --dev --json`            | Four slots, projected as `id`, `year`, `slot`, `evaluationDate` and `label`.                                                                                                                                              | `/app/rotations`            |
| `invites`              | `pnpm -s jcep invites list --dev --json`              | Status and expiry only: `active`, `disabled`, `expired` and `used`, with no code, invitee or user linkage.                                                                                                                | `/app/admin/invites`        |
| `reference-contracts`  | `pnpm -s jcep reference-contracts list --dev --json`  | The bounded contract list: fourteen permission keys, three role presets and the executable contracts.                                                                                                                     | read-only inspection        |

Never paste command output that contains a name into a ticket, a PR body or a CI log.

## Local smoke matrix

| Scenario                    | Steps                                                                                                                                                                          | Expected observable                                                                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local dev deployment        | On a target where no group has completed: run `pnpm dev`, then `pnpm migrate`, then `bun scripts/migrate.ts --verify-reference-seed`, then one `list --dev --json` per module. | Seed completes; verification exits `0`; each module lists its documented shape. On a target whose groups already completed, `pnpm migrate` re-runs nothing: reset the disturbed group first ([Guard rehearsal](#guard-rehearsal)). |
| Local web                   | Start the webapp against the additive backend and open the routes in the acceptance table.                                                                                     | Every route renders from the additive tables and no page behaves differently from the baseline.                                                                                                                                    |
| Write gate closed           | With `JCEP_REFERENCE_WRITES_ENABLED` unset, run a `create` with `--dev`.                                                                                                       | Exit `5` `WRITE_DISABLED`; nothing is written.                                                                                                                                                                                     |
| Write gate open, sanctioned | Enable the gate for the session, run a create/update/delete round trip on a scratch id, then re-run the seed.                                                                  | The round trip succeeds; the re-run preserves the edit because the group marker makes the seed an early return.                                                                                                                    |
| Failed seed and retry       | Run the rehearsal suite in `services/backend/convex/referenceData.spec.ts`, describe `reference data: release rehearsal`, and perform the anchor state check it asserts.       | The app keeps serving during the failed seed; the retry completes every group; the anchor ends with all nine groups and no failures.                                                                                               |

## Guard rehearsal

The pre-deploy guard was rehearsed on an isolated target in four states. Repeat it there and never
against a deployment whose data you cannot restore.

| State             | Target state                                  | Exit | Message                                                           |
| ----------------- | --------------------------------------------- | ---- | ----------------------------------------------------------------- |
| Fully seeded      | the anchor names all nine groups              | `0`  | `Reference seed verified: every group is complete.`               |
| No anchor         | no anchor row, so no group has completed      | `1`  | `Reference seed has not started: … Pending groups: <all nine>.`   |
| One group pending | the anchor names eight groups                 | `1`  | `Reference seed incomplete; groups pending: programme-content. …` |
| One group failed  | one group's migration failed after a conflict | `1`  | `Reference seed group failed: programme-schedule. …`              |

Only the first state exits `0`. Every diagnostic names the group, never a row, and the check writes
nothing: the anchor row is identical before and after a verification run.

Restoring a disturbed target is not a re-run of `pnpm migrate`. The `@convex-dev/migrations`
component records a completion per migration and skips a migration whose record is `isDone: true`,
so a group that already completed is never re-run: rewind its anchor marker and it stays pending
with nothing to pick it up, until the poll reaches its five-minute deadline and reports a timeout.
Reset that group's migration instead. From `services/backend`, run
`npx convex run migrations:seedProgrammeSchedule '{reset: true}'`, plus `--prod` and the deployment
key for a deployed target. A reset restarts the migration from the beginning, which re-seeds the
group and re-adds its anchor marker, and it resets the migration's own completion record rather
than any table. `SEED_GROUP_MIGRATIONS` in `services/backend/convex/migrations.ts` maps each group
to its migration; reset every group the rehearsal disturbed.

The production recovery path is unaffected: a group that genuinely fails never records a completion,
so its migration row stays `isDone: false` and `pnpm migrate` does retry it. Only a group that
completed needs a reset, and a completed group is an early return on every later run — which is why
this arises only on a rehearsal target that was deliberately disturbed.

## Private parity evidence

Record parity evidence privately, in the operator channel, never in this repository, a PR body or a CI log.

For each target, record:

- the candidate counts, `13` / `5` / `6` / `8` across batches `2027` / `2026` / `2025` / `2024`, and the total of `32` rows, produced by `pnpm -s jcep programme-candidates list --dev --json` and one `--batch <yyyy>` read per batch;
- a SHA-256 of the canonical JSON of the ordered `(candidateId, fullName, birthYear)` projection taken from the target; the CLI returns the candidate id as `id`. Produce the projection from the CLI output, order it by candidate id, canonicalise it, then hash it;
- the anchor state check, produced by the status query: all nine groups complete, empty `failed`, empty `pending`.

The hash and the counts go in the private operator channel. The repository, the PR body and CI logs carry status markers and counts only — never names, never PII, never URLs.

## PR 2 readiness gate

Before PR 2 merges:

- `bun scripts/migrate.ts --verify-reference-seed` must exit `0` against the production target, using the same deployment key the deploy job uses.

`.github/workflows/deploy-prod.yml` enforces the backend half of that gate:

- The workflow-level `concurrency` group `production-deployment` runs with `cancel-in-progress: false`. A run that arrives while one is in progress waits instead of cancelling it. GitHub keeps one running run and one pending run per group, and a later arrival replaces the pending one, never the running one. A deploy stopped between the Convex deploy and the migrations would leave the deployed backend and the reference seed out of step.
- `Verify reference seed before deploy` runs before `Deploy Backend to Convex`, with `CONVEX_DEPLOY_KEY_PROD` and `bun scripts/migrate.ts --verify-reference-seed`. It performs no migration and writes nothing. A missing anchor, a pending group or a failed group fails the job before anything is deployed.
- The check reads the deployment that is about to be replaced. A deployment that predates the additive release has no status query, so the check fails closed with a fixed "status is unavailable" diagnostic. The first cutover deploy therefore cannot start until the seed is verified on the target it replaces.

That guard protects the backend job only. The independent frontend release keeps its own explicit pre-merge operator checks:

- the seed is verified;
- read parity holds for every surface in the acceptance table;
- the write gate is still off until cutover parity is confirmed.

## Rollback

Owner: the deployment operator who holds the production Convex key — a role, not a person.

Checks, in order:

1. Read the status query and identify the failed or pending group.
2. Diagnose from the fixed diagnostic. A conflict message names the group, never a row.
3. Correct the data or the cause.
4. Re-run `pnpm migrate`.
5. Re-run the verification.

Never reset or drop tables to recover. Operator edits made after seeding are preserved by the group markers. If the webapp must be reverted, revert application code only and leave the additive tables and seed data in place. Keep the write gate off while rolling back.

## Known generality limits

The review question bank projection reports the current schema version (`CURRENT_REVIEW_SCHEMA_VERSION`) rather than the row's own `schemaVersion`. This is provably equivalent while only structure version 1 exists, so the projection is correct today. The first change that introduces a second schema version must read the row's value instead. Keep this as a standing state check so it is not lost.
