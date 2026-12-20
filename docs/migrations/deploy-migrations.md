# Deploy migrations

A merge to `master` migrates the production deployment. You do not run a command.

## What the deploy runs

`.github/workflows/deploy-prod.yml` deploys the backend, then runs `pnpm migrate`. The script does three things:

1. It writes the reference-seed anchor.
2. It starts `migrations:runAll`.
3. It polls `migrations:getRunAllStatus` until every step is done, one step fails, or the wait limit passes.

`runAll` runs twenty-two steps in one order. The first twelve are the older steps. The last ten are the backfill steps:

| #   | Step                                               | Effect                                                     |
| --- | -------------------------------------------------- | ---------------------------------------------------------- |
| 13  | `candidates/backfill:seedCandidateIdCounter`       | Ratchets the candidate id counter above every existing id  |
| 14  | `directory/backfill:backfillCandidateContacts`     | Creates one contact with a member ID per active candidate  |
| 15  | `candidates/backfill:backfillCandidateMemberships` | Opens one membership per active candidate                  |
| 16  | `candidates/backfill:convertCandidateBatches`      | Converts birth-year catalogue rows to batch years          |
| 17  | `directory/backfill:backfillApplicationContacts`   | Links or creates the contact of each application           |
| 18  | `directory/backfill:backfillParticipantContacts`   | Links each rotation participant to its application contact |
| 19  | `directory/backfill:backfillReviewFormContacts`    | Links the Junior Commander and buddy sides of each form    |
| 20  | `directory/backfill:backfillDuplicateSuggestions`  | Writes duplicate hints for all contacts                    |
| 21  | `candidates/backfill:backfillCandidateRoles`       | Opens the `candidate` role on each migrated contact        |
| 22  | `candidates/backfill:backfillCandidateTags`        | Writes one `jcep_batch` tag per membership                 |

The order matters. A later contact step must see every contact an earlier step creates. The duplicate step runs after every contact step, because a done step never runs again. The role and tag steps run last, because they read the contacts and memberships the earlier steps create.

## A red migrate job

The job fails in three cases:

- A step failed. The log names the step and its error. The series stopped there, so no later step ran.
- The series stopped without finishing. Three idle polls cause this. A canceled or lost worker causes it.
- The wait limit passed. The default is 10 minutes. Set `MIGRATE_WAIT_MS` to change it.

The data keeps migrating after a timeout. Only the job is red.

## Resume

1. Read the failed step in the log.
2. Fix the cause. Do not delete data to force a rerun.
3. Rerun the failed workflow job. Or run `CONVEX_DEPLOY_KEY=… pnpm migrate`. Or run `npx convex run migrations:runAll --prod`.

A rerun skips done steps and resumes the failed step from its cursor. Never pass `reset` to resume; it restarts the series from the beginning.

## Check the state

```bash
npx convex run migrations:getRunAllStatus --prod
```

The result is `state`, `pending` and `failed`. `state` is one of `done`, `running`, `failed`, `idle`.

## Dry run and rehearse

The two standalone runners stay for a dry run:

```bash
npx convex run candidates/backfill:runCandidateIdentityMigration '{"dryRun":true}'
npx convex run directory/backfill:runContactBackfill '{"dryRun":true}'
```

A dry run runs one batch and rolls it back. It exits non-zero by design. Read the status line in the message, not the exit code.

Before you start a standalone runner, check `getRunAllStatus`. Do not start one while a deploy is active. Both paths share the migration state, and the per-name guard is the only protection.

## What stays manual

- Duplicate review and contact merges. These are decisions, not migrations.
- Participants with no application. The backfill leaves them unlinked and the report lists them.
