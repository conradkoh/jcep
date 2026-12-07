# Candidate identity migration

This runbook converts the frozen candidate snapshot into server-issued ids and explicit batch memberships. Run it once per deployment, directly after the code push.

## What it changes

- `programmeCandidateIdCounter` is ratcheted above every existing candidate id, including deleted rows.
- One contact with a member ID is created for each active candidate that has no contact.
- One open membership row is created per active candidate, from the legacy birth-year rule.
- `programmeCandidateBatches` becomes a catalogue of batch years; the legacy projection rows are removed.
- The candidate contract loses its client-supplied id and gains `memberId`, `batchYears` and `endedBatches`.

## Order

1. Push the code with the Phase A schema.
2. Run the runner with `{"dryRun":true}` to inspect the work. The dry run exits non-zero by design.
3. Run the runner.
4. Run the runner again to confirm idempotency.

## Commands

```bash
npx convex run candidates/backfill:runCandidateIdentityMigration '{"dryRun":true}'
npx convex run candidates/backfill:runCandidateIdentityMigration
```

## Dry run

The dry run runs one batch and then rolls it back. It prints `Error: Dry run attempted to update state - rolling back transaction.` and exits with a non-zero code by design. Read the status line in that message. Do not read the exit code as a failed migration, and do not add a retry.

## Migration window

Until the runner finishes, `listCandidateBatches` returns nothing and batch filters return nothing. The batch reads follow membership rows, and the runner creates those rows. Run the runner directly after the push to keep the window short.

## Idempotency proof

A second run adds no membership and issues no id. The counter never moves backwards, and a rerun with a reset cursor leaves the snapshot unchanged. Candidate ids, names, birth years and revisions do not change.

## Verification

Run `pnpm -s jcep programme-candidates list --dev`. Every row shows a `MEMBER` value and a `BATCHES` value. Run a create: it returns `cand-040` and an `M…` member ID on a freshly seeded deployment. Run `pnpm -s jcep contacts show M00001 --dev`: the contact shows the `candidate` role and `cand-040`.

## Phase A and Phase B

Phase A keeps `birthYear` and `activeCount` as optional legacy fields on `programmeCandidateBatches`. Only the conversion migration reads them. Phase B narrows those fields in a later release, after the identity runner has completed on every deployment.

## Rollback

There is no rollback. The change is additive: it adds a counter, contacts, memberships and catalogue rows without deleting candidate records. Do not delete membership rows to reverse the migration.
