# Candidate batch tags: cutover and rollback

This runbook covers the release that turns programme candidates into contacts with tags. Read [candidate-identity.md](candidate-identity.md) first for the earlier identity steps.

## What the cutover changes

- A candidate becomes a contact with an open `candidate` role and zero or more `jcep_batch:<year>` tags. Tags are labels. They never change a role, a stage, a status or a permission.
- The contact list gains a `JCEP batch` quick filter. The candidate page `/app/programme-candidates` redirects to `/app/contacts`, and its navigation card is removed.
- `cand-NNN` retires as an active key. A migrated contact shows it read-only as `Legacy candidate ID`. Every CLI command uses a member ID.
- The CLI module keeps the name `programme-candidates`. It needs `directory:manage` and skips the reference write gate.

## The two steps and their order

`migrations:runAll` appends two steps after `directory/backfill:backfillDuplicateSuggestions`:

1. `candidates/backfill:backfillCandidateRoles` opens the `candidate` role for every non-deleted legacy candidate with a contact.
2. `candidates/backfill:backfillCandidateTags` writes one `contactTags` row per membership. An active membership becomes an active tag; an ended membership becomes a removed tag with the same start and end times.

The standalone runner `candidates/backfill:runCandidateIdentityMigration` runs the same two steps for a dry run or a reset. Both steps need the contacts and memberships created by earlier steps, so they run last.

## Idempotency proof

A rerun writes no duplicate active tag and no duplicate history row. For an ended membership, the step looks for a row with the same start and end times before it inserts. A reset rerun and a second `runAll` leave tags, roles, contacts, audit rows and counters unchanged. The tag steps write no `tag_add` or `tag_remove` audit entry. A reset rerun is the one exception to that rule: if an operator removes a tag after the cutover, the step sees no active row for that membership and adds the tag again. A plain `runAll` rerun is a no-op.

## Record the release time

Write the UTC time of the cutover deploy into the release notes before you deploy. The rollback replay needs it.

## Rollback window

The rollback window is one release. To roll back, redeploy the previous release. Its reads use the frozen legacy tables. Writes made after the cutover are not in those tables.

## Replay step

1. List `contactTags` rows whose `startedAt` or `endedAt` is after the recorded release time.
2. List `contactAuditEntries` rows with action `tag_add` or `tag_remove` after the same time.
3. Re-enter those tags and changes through the previous release's CLI before you resume normal work.

No tool builds this replay. An operator performs it by hand.

## Frozen tables

After the cutover, no product read or write touches `programmeCandidates`, `programmeCandidateMemberships`, `programmeCandidateBatches`, or `programmeCandidateIdCounter`, except the identity migration steps and the restore of a recorded pre-cutover merge in `unmergeContacts`. The one read that remains is the contact record's `legacyCandidateId` lookup on `programmeCandidates`.

Deleting the legacy tables is a separate later change with its own approval. Do not drop them in this release.
