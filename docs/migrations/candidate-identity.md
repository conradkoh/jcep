# Candidate identity migration

This runbook converts the frozen candidate snapshot into server-issued ids and explicit batch memberships. The deploy runs it. You do not run a command after the merge.

## What it changes

- `programmeCandidateIdCounter` is ratcheted above every existing candidate id, including deleted rows.
- One contact with a member ID is created for each active candidate that has no contact.
- One open membership row is created per active candidate, from the legacy birth-year rule.
- `programmeCandidateBatches` becomes a catalogue of batch years; the legacy projection rows are removed.
- The candidate contract loses its client-supplied id and gains `memberId`, `batchYears` and `endedBatches`.

## Order

1. Merge to `master`. The deploy pushes the Phase A schema and then runs `pnpm migrate`.
2. `pnpm migrate` runs `migrations:runAll`, which includes the five identity steps.
3. The migrate job waits until every step is done. Read `docs/migrations/deploy-migrations.md` for the wait and failure rules.

## Commands

```bash
# Dry run: one batch, rolled back. Exits non-zero by design.
npx convex run candidates/backfill:runCandidateIdentityMigration '{"dryRun":true}'

# Rerun or resume by hand. Only needed when the deploy job failed.
npx convex run migrations:runAll --prod
```

## Dry run

The dry run runs one batch and then rolls it back. It prints `Error: Dry run attempted to update state - rolling back transaction.` and exits with a non-zero code by design. Read the status line in that message. Do not read the exit code as a failed migration, and do not add a retry.

## Migration window

Until the membership step finishes, `listCandidateBatches` returns nothing and batch filters return nothing. The batch reads follow membership rows. The window closes when the deploy job finishes, or earlier when the last batch of the membership step commits.

## Idempotency proof

A second run adds no membership and issues no id. The counter never moves backwards, and a rerun with a reset cursor leaves the snapshot unchanged. Candidate ids, names, birth years and revisions do not change.

## Verification

Run `pnpm -s jcep programme-candidates list --dev`. Every row shows a `MEMBER` value and a `BATCHES` value. Run a create: it returns `cand-040` and an `M…` member ID on a freshly seeded deployment. Run `pnpm -s jcep contacts show M00001 --dev`: the contact shows the `candidate` role and `cand-040`.

## Phase A and Phase B

Phase A keeps `birthYear` and `activeCount` as optional legacy fields on `programmeCandidateBatches`. Only the conversion migration reads them. Phase B narrows those fields in a later release, after the identity runner has completed on every deployment.

## Rollback

There is no rollback. The change is additive: it adds a counter, contacts, memberships and catalogue rows without deleting candidate records. Do not delete membership rows to reverse the migration.
