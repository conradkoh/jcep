# Workspace CLI

`pnpm -s jcep` is the workspace operator CLI: it talks to real Convex deployments, not to fakes or a test harness. It lives in `apps/cli` (package `@workspace/cli`, `private: true`, no `bin`, no build step, no global install). The root `package.json` script `jcep` runs `bun apps/cli/src/main.ts`, so run every command from the repository root.

Production is the default target for reads; writes need an explicit `--prod` or `--dev` plus confirmation. Agent rules are in [AGENTS.md](../AGENTS.md#workspace-cli).

## Breaking change: candidate batch tags

`programme-candidates` now needs `directory:manage` and uses member IDs only. A `cand-NNN` key is refused. Writes have no revision token and skip the reference write gate. The candidates page redirects to `/app/contacts`.

## Quick start

```bash
# See the modules and global flags.
pnpm -s jcep --help

# Log in to dev with a code generated from the dev web app
# (Profile settings -> Generate Login Code; codes last 1 minute).
pnpm -s jcep auth login --dev

# Read the dev deployment as one JSON line. Nothing is written to stderr.
pnpm -s jcep applications list --dev --json
```

`apps/cli/deployments.json` sets the production URL to `https://prestigious-emu-905.convex.cloud`. A production command needs a stored production login. Without one it exits 3 `NOT_LOGGED_IN`. Run `pnpm -s jcep auth login --prod` to store one. There is no implicit dev fallback: use `--dev` for dev work.

`pnpm -s` suppresses pnpm's own status lines, which matters when stdout must stay a single JSON line.

## Modules and commands

| Module                 | Summary                                                                        |
| ---------------------- | ------------------------------------------------------------------------------ |
| `auth`                 | Log in, log out, and show who you are.                                         |
| `applications`         | List, show, count, archive, and unarchive applications.                        |
| `contacts`             | List, show, create, update, archive, and link directory contacts.              |
| `programme-candidates` | List, show, create, update, and delete candidates as contacts with batch tags. |
| `age-groups`           | List, show, create, update, and delete age groups.                             |
| `review-questions`     | Read, create, update, publish, and delete question banks.                      |
| `programme-schedule`   | List, show, create, update, and delete the schedule.                           |
| `programme-content`    | Read, create, update, publish, and delete content revisions.                   |
| `rotations`            | List, show, create, update, delete rotations and their rosters.                |
| `review-forms`         | List, show, create, update, and link review forms.                             |
| `reference-contracts`  | List and show the shipped code contracts.                                      |
| `skill`                | Print the operator guide. No login needed.                                     |

`auth` commands:

| Command       | What it does                                                                           | Flags                                                                                                |
| ------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `auth login`  | Verifies a login code, then stores that target's session. Defaults to production.      | `--code <code>` uses the argument instead of the prompt; `--force` signs out the stored login first. |
| `auth logout` | Signs out the stored session and deletes the local credential. Defaults to production. | none                                                                                                 |
| `auth whoami` | Shows name, access level, auth method, and whether `applications:manage` is present.   | none                                                                                                 |

`applications` commands:

| Command                                  | What it does                                                                        | Flags                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `applications list`                      | Lists applications grouped by submission year, newest first.                        | `--archived` shows archived records only; `--year <yyyy>` shows one four-digit year. |
| `applications show <applicationId>`      | Shows every stored field for one application, including contact number and reasons. | none                                                                                 |
| `applications summary`                   | Shows the total and per-year counts across active and archived records.             | none                                                                                 |
| `applications archive <applicationId>`   | Archives one application. Requires `--prod` or `--dev`; confirms unless `--yes`.    | none                                                                                 |
| `applications unarchive <applicationId>` | Restores one archived application. Same target and confirmation rules.              | none                                                                                 |

Every reference module shares one command shape:

| Command       | What it does                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `list`        | Lists one page of rows, or every row for a bounded module.                                        |
| `show <id>`   | Shows one row by its operator id.                                                                 |
| `create <id>` | Creates one row from a JSON `--input` file. `programme-candidates create` takes no positional id. |
| `update <id>` | Updates one row from a JSON `--input` file, or publishes a draft with `--publish`.                |
| `delete <id>` | Deletes one row. A draft delete leaves a tombstone.                                               |

`reference-contracts` has no write permission and registers only `list` and `show`. `rotations` adds roster and rotation writes; they are documented in [Rotations and rosters](#rotations-and-rosters).

## Reference data commands

| Module                 | Commands                                      | Permission                         | Filters                       |
| ---------------------- | --------------------------------------------- | ---------------------------------- | ----------------------------- |
| `programme-candidates` | `list` `show` `create` `update` `delete`      | `directory:manage`                 | `--batch <yyyy>`              |
| `applications`         | `list` `show` `summary` `archive` `unarchive` | `applications:manage`              | `--archived`, `--year <yyyy>` |
| `age-groups`           | `list` `show` `create` `update` `delete`      | `settings:read` / `settings:write` | none                          |
| `review-questions`     | `list` `show` `create` `update` `delete`      | `reviews:manage`                   | `--drafts`                    |
| `programme-schedule`   | `list` `show` `create` `update` `delete`      | `settings:read` / `settings:write` | none                          |
| `programme-content`    | `list` `show` `create` `update` `delete`      | `settings:read` / `settings:write` | `--drafts`                    |
| `rotations`            | `list` `show` (writes: see below)             | `rotations:manage`                 | `--year <yyyy>`               |
| `reference-contracts`  | `list` `show`                                 | `settings:read`                    | none                          |

`programme-candidates` writes skip the reference write gate: they need `directory:manage` and an explicit dev or prod target, but no `JCEP_REFERENCE_WRITES_ENABLED` flag.

The reference `rotations list` and `show` project only `id`, `year`, `slot`, `evaluationDate`, and `label`; they never read participants, review forms, or applications. `reference-contracts` is read-only by design: no write endpoint exists. It reports the six shipped contracts in fixed order: rotation calendar defaults, rotation slots, review form statuses, review form sections, review form schema versions, and the review year window.

`review-questions` ids are `schemaVersion:generation` (`1:1`, `1:2`). `programme-content` ids are the generation string (`1`, `2`). Both list published revisions newest first; pass `--drafts` to list drafts instead.

## Write lifecycle

The versioned lifecycle below applies to `age-groups`, `review-questions`, `programme-schedule`, and `programme-content` only. Rotation, roster, and review form writes use the confirmation rules in this section's last paragraph, not revisions.

- `create <id> --input <path>` inserts a draft at revision 1.
- `update <id> --input <path> --expect-revision <n>` updates a draft. A same-payload update at the expected revision returns the current row without bumping `revision`.
- `update <id> --publish --expect-revision <n>` publishes a draft; it reads no input file.
- `delete <id> --expect-revision <n>` tombstones a draft. The row disappears from `list`; ids never recycle.
- A state-changing write increments `revision` exactly once.
- A stale `--expect-revision` exits 7 `CONFLICT` with `details.expectedRevision` and `details.currentRevision`.
- A create whose id or generation collides exits 7 `CONFLICT`; when a row exists its revision is in `details.currentRevision`.
- Published revisions are immutable: editing or deleting one exits 4 `REFERENCE_IN_USE`.
- Publishing is one-way and advances only forward; an older draft cannot publish past the published head.
- A repeated delete on the same tombstone with the tombstone's revision returns the original result; any other revision is a `CONFLICT`.
- Protocol-required rows behave like published rows: a legacy caller reaching a review form pinned above generation 1 receives `UPGRADE_REQUIRED` and must use a newer client.

Writes ask for confirmation in a terminal. Without a terminal, add `--yes`. `--json` always needs `--yes` for a write.

## Write gate

Reference-data writes are refused with exit 5 `WRITE_DISABLED` unless the deployment sets `JCEP_REFERENCE_WRITES_ENABLED=true`. Reads always work; the CLI cannot override the gate. The gated modules are `age-groups`, `review-questions`, `programme-schedule`, and `programme-content`; `auth`, `applications`, `contacts`, `programme-candidates`, `rotations`, `review-forms`, `skill`, and `reference-contracts` are unaffected. Roster, contact, candidate and review form writes need their own permission on the server and skip this gate.

## Programme candidates

A candidate is a contact with an open `candidate` role and zero or more `jcep_batch:<year>` tags. Every command uses a member ID; a `cand-NNN` key is refused.

- `list [--batch yyyy]`: one page of candidates with `MEMBER`, `NAME`, `BORN`, and `BATCHES` columns. `--batch` selects one active `jcep_batch` tag value.
- `show <memberId>`: prints the contact record. A contact without a candidate role is not found.
- `create --input <path>`: keys `fullName`, `birthYear`, `batchYears`, and `memberId`. Give a new name and birth year to create a contact, or `memberId` to add the role and tags to an existing contact.
- `update <memberId> --input <path>`: keys `fullName`, `birthYear`, and `batchYears`. An update replaces the active tag set; a removed year stays as history. Omit `batchYears` to keep the current set.
- `delete <memberId>`: ends the candidate role. The contact and its batch tags stay.

The module needs `directory:manage` and skips the reference write gate. Writes ask for confirmation; add `--yes` in a non-terminal. There is no revision token: concurrent edits are last write wins.

## Example JSON input and output per writable DTO

`programme-candidates`:

```json
{ "fullName": "Zoe Lim", "birthYear": 2008, "batchYears": [2027, 2028] }
```

```json
{
  "memberId": "M00001",
  "fullName": "Zoe Lim",
  "birthYear": 2008,
  "batchYears": [2027, 2028],
  "createdContact": true
}
```

Create against an existing member:

```json
{ "memberId": "M00012", "batchYears": [2028] }
```

`age-groups`:

```json
{ "reviewLabel": "Ranger Kids", "applicationDescriptionOverride": "Rangers Kids" }
```

```json
{
  "id": "RK",
  "reviewLabel": "Ranger Kids",
  "applicationDescriptionOverride": "Rangers Kids",
  "revision": 1
}
```

`review-questions`:

```json
{
  "buddyEvaluation": {
    "tasksParticipated": "Which tasks?",
    "strengths": "Which strengths?",
    "areasForImprovement": "Which areas?",
    "wordsOfEncouragement": "Any encouragement?"
  },
  "jcReflection": {
    "activitiesParticipated": "Which activities?",
    "learningsFromJCEP": "What did you learn?",
    "whatToDoDifferently": "What would you change?",
    "goalsForNextRotation": "What are your goals?"
  },
  "jcFeedback": { "gratitudeToBuddy": "Thanks!", "programFeedback": "Feedback" }
}
```

```json
{
  "id": "1:2",
  "schemaVersion": 1,
  "generation": 2,
  "state": "draft",
  "revision": 1,
  "content": { "buddyEvaluation": {}, "jcReflection": {}, "jcFeedback": {} }
}
```

`programme-schedule`:

```json
{ "url": "https://example.com/schedule", "title": "JCEP 2026 Schedule", "description": "Dates" }
```

```json
{
  "id": "schedule",
  "url": "https://example.com/schedule",
  "title": "JCEP 2026 Schedule",
  "description": "Dates",
  "revision": 1
}
```

`programme-content`:

```json
{
  "heading": "Royal Rangers Outpost 1 - Junior Commander Exposure Programme 2025",
  "motto": { "title": "Royal Rangers Motto", "emphasis": "Ready", "body": "Meaning of Motto" },
  "pledge": { "title": "Royal Rangers Pledge", "body": "With God's help" },
  "code": {
    "title": "Royal Rangers Code",
    "entries": [{ "label": "ALERT", "body": "He is mentally, physically, and spiritually alert." }]
  },
  "acknowledgement": "By applying for this programme..."
}
```

```json
{
  "id": "2",
  "generation": 2,
  "state": "draft",
  "revision": 1,
  "content": {
    "heading": "Programme 2026",
    "motto": {},
    "pledge": {},
    "code": {},
    "acknowledgement": ""
  }
}
```

## Rotations and rosters

Every command in this section needs `rotations:manage`. Each write needs `--dev` or `--prod`. A write asks for confirmation in a terminal; without a terminal, add `--yes`. `--json` always needs `--yes` for a write.

| Command                                             | What it does                                                                            | Flags                                                                                               | Result (`data`)                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `rotations create`                                  | Creates one rotation.                                                                   | `--year <yyyy>`, `--slot <1-4>`, `--evaluation-date <yyyy-mm-dd>`, `--label <text>` (optional)      | `{rotationId}`                                                            |
| `rotations update <rotationId>`                     | Changes the evaluation date or the label. Omitted fields keep their values.             | `--evaluation-date <yyyy-mm-dd>`, `--label <text>`. Give at least one. `--label=` clears the label. | `{rotationId}`                                                            |
| `rotations delete <rotationId>`                     | Deletes a rotation with no participants and no review forms.                            | none                                                                                                | `{rotationId, deleted: true}`                                             |
| `rotations participants list <rotationId>`          | Lists the roster by member ID, name, then participant ID.                               | none                                                                                                | `{items: [{memberId, contactId, id, applicationId, fullName, ageGroup}]}` |
| `rotations participants add <rotationId>`           | Adds one application to this rotation only.                                             | `--application <applicationId>`, `--age-group RK\|DR\|AR\|ER`                                       | `{participantId}`                                                         |
| `rotations participants add-contact <rotationId>`   | Places a contact with no application on this rotation.                                  | `--contact <memberId>`, `--age-group RK\|DR\|AR\|ER`                                                | `{participantId}`                                                         |
| `rotations participants remove <participantId>`     | Removes one participant. Linked review forms stay and lose their participant link.      | none                                                                                                | `{participantId, removed: true}`                                          |
| `rotations participants assign <applicationId>`     | Places an application on a rotation. It may move the application from another rotation. | `--rotation <rotationId>`, `--age-group RK\|DR\|AR\|ER`                                             | `{participantId}`                                                         |
| `rotations participants set-age-group <rotationId>` | Sets the age group on this rotation. `none` removes the application from this rotation. | `--application <applicationId>`, `--age-group RK\|DR\|AR\|ER\|none`                                 | `{participantId}`; `null` after `none`                                    |

Rules:

- **UTC dates.** A `yyyy-mm-dd` value is read as midnight UTC. A date that does not exist, such as `2025-02-30`, exits 2 `USAGE_INVALID_ARGUMENT`.
- **Move semantics.** `assign` and `set-age-group` move an application that has exactly one row on another rotation. If the application already has a row on the destination, that row keeps its ID and takes the new age group. If the application has two or more rows elsewhere and none on the destination, the command exits 7 `CONFLICT`. Remove the intended row with `rotations participants remove <participantId>`, then retry.
- **Unlinking.** Removing, moving, unassigning, or clearing a participant clears `participantId` on every linked review form, archived forms included, in the same write. The forms stay, with their year and slot.
- **Stale-link repair.** A review form that points at a deleted participant does not block a new link. Link it again with `review-forms link`.
- **Delete guard.** Deleting a rotation with participants or review forms exits 4 `REFERENCE_IN_USE`. Remove the participants and delete or move its forms first. The rotation page shows the same rule.
- **Reads.** `rotations list` and `rotations show` keep the reference shape: `{items, nextCursor}` and `{id, year, slot, evaluationDate, label}`.
- **Contacts without applications.** `add-contact` places a contact that has no application. An archived contact exits 2 `INVALID_INPUT`.
- **Full IDs.** Roster lists show the full participant and application IDs. Roster rows carry `memberId` and `contactId`, and both are null when the row has no contact link.
- **Copy IDs.** Copy the full Convex document ID for rotation delete and roster writes. A malformed ID exits 2 with `USAGE_INVALID_ARGUMENT`.

Dev examples (use a synthetic label and an unused year and slot):

```bash
pnpm -s jcep rotations create --year 2099 --slot 1 --evaluation-date 2099-03-01 --label "Synthetic test" --dev --yes --json
pnpm -s jcep rotations participants add <rotationId> --application <applicationId> --age-group RK --dev --yes --json
pnpm -s jcep rotations participants list <rotationId> --dev --json
pnpm -s jcep rotations show <rotationId> --dev --json
```

## Contacts

Every `contacts` command needs `directory:manage`. Every write needs `--dev` or `--prod` and asks for confirmation. Contact writes skip the reference write gate.

A member ID starts with `M` and has five or more digits, for example `M00001`. A contact has no delete command. Archive the contact instead.

| Command                              | What it does                                                          | Flags                                                                                                               | Result (`data`)                             |
| ------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `contacts list`                      | Lists one page of 50 contacts.                                        | `--search <text>`, `--stage <stage>`, `--status <active\|archived\|merged>`, `--tag <ns:value>`, `--cursor <token>` | `{items, nextCursor, truncated}`            |
| `contacts show <memberId>`           | Shows one contact, including the full phone number and email address. | none                                                                                                                | the contact detail                          |
| `contacts create`                    | Creates one contact.                                                  | `--name <text>`, `--phone <number>`, `--email <email>`, `--birth-year <yyyy>`, `--commander`                        | `{contactId, memberId, possibleDuplicates}` |
| `contacts update <memberId>`         | Changes one contact. Give at least one field.                         | `--name <text>`, `--phone <number>`, `--email <email>`, `--birth-year <yyyy>`                                       | `{contactId, memberId, possibleDuplicates}` |
| `contacts archive <memberId>`        | Archives one contact. The history and the links stay.                 | none                                                                                                                | `{memberId, contactId, status}`             |
| `contacts unarchive <memberId>`      | Restores one archived contact.                                        | none                                                                                                                | `{memberId, contactId, status}`             |
| `contacts link-account <memberId>`   | Links one account, found by email.                                    | `--email <email>`                                                                                                   | `{memberId, contactId, userId}`             |
| `contacts unlink-account <memberId>` | Clears the account link. The contact keeps every record.              | none                                                                                                                | `{memberId, contactId}`                     |

Rules:

- A search matches a name word, a member ID, a full phone number, the last four phone digits, or an email address.
- `--tag <ns:value>` selects contacts holding one active tag. Repeat the flag or join values with commas. Several tags combine with OR and with every other filter using AND. Example: `contacts list --tag jcep_batch:2027 --tag jcep_batch:2028`.
- `show` prints `Tags:` with the active tags and `Legacy candidate ID:` for a migrated candidate.
- List rows show the last four phone digits only. They show no email address.
- `show` prints personal data. Do not paste it into shared logs.
- A duplicate hint is a warning. It never blocks the write.
- `link-account` needs exactly one matching account. It exits 6 `NOT_FOUND` for none and 7 `CONFLICT` for more than one.
- A merged contact cannot be edited.
- `--phone=`, `--email=` and `--birth-year=` clear the field on `update`.
- `truncated: true` means the filter reached its scan limit.

Dev example:

```bash
pnpm -s jcep contacts list --dev --json
```

## Review forms

`review-forms` needs `reviews:manage`, except `link`, which needs `rotations:manage`. Writes need `--dev` or `--prod`, and they skip the reference write gate.

| Command                        | What it does                                                        | Flags                                                                                                                   | Result (`data`)           |
| ------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `review-forms list`            | Lists active forms for one year, newest first. One page of 50 rows. | `--year <yyyy>` (required), `--rotation <1-4>`, `--status <status>`, `--cursor <token>`                                 | `{items, nextCursor}`     |
| `review-forms show <formId>`   | Shows one form, including an archived form.                         | none                                                                                                                    | form projection           |
| `review-forms create`          | Creates a form from a participant.                                  | `--participant <participantId>`, `--buddy-contact <memberId>`                                                           | `{formId}`                |
| `review-forms update <formId>` | Changes the particulars. Give at least one field.                   | `--evaluation-date <yyyy-mm-dd>`, `--buddy-contact <memberId>`, `--jc-contact <memberId>`, `--age-group RK\|DR\|AR\|ER` | `{formId}`                |
| `review-forms link <formId>`   | Links a form to a participant.                                      | `--participant <participantId>`                                                                                         | `{formId, participantId}` |

Statuses are `not_started`, `in_progress`, `complete`, and `submitted`.

Form projection fields: `id`, `year`, `rotationNumber`, `rotationId`, `participantId`, `buddyName`, `juniorCommanderName`, `juniorCommanderMemberId`, `buddyMemberId`, `ageGroup`, `evaluationDate` (UTC milliseconds), and `status`. Both member ID fields hold a string or null. Access tokens and question responses never appear in any operator result.

Rules:

- **Create.** The year, slot, evaluation date, and junior commander come from the participant's contact. The buddy is a commander contact, given by member ID. The CLI copies its name onto the form. A buddy contact that is not a commander exits 2 `INVALID_INPUT`.
- **Contacts.** A contact link update copies the contact display name onto the form. The Buddy contact must be an active commander. A missing contact exits 6 `NOT_FOUND`. An archived, merged or non-commander buddy contact exits 2 `INVALID_INPUT`. Create a contact first with `contacts create --name <text> --commander`.
- **One active form per participant.** A second create or link for the same participant exits 4 `REFERENCE_IN_USE`.
- **Live link.** A form linked to another live participant exits 7 `CONFLICT`. Remove that participant from its rotation first, then link again.
- **Submitted forms.** An update to a submitted form exits 2 `INVALID_INPUT`.
- **Continuation.** The hint after a human list repeats every active filter.
- **Full IDs.** Review form lists show the full form ID.
- **Copy IDs.** Copy the full Convex document ID for review form show, update, and link. A malformed ID exits 2 with `USAGE_INVALID_ARGUMENT`.

Dev example:

```bash
pnpm -s jcep review-forms list --year 2099 --rotation 1 --dev --json
```

## Skill guide

`pnpm -s jcep skill activate` prints the operator guide: the modules, the permissions, the write rules, and examples. It is offline. It reads no credential and contacts no deployment. Its JSON form is one envelope with `"target": null`, `"command": "skill.activate"`, and `"data": {"lines": [...]}`.

## Pagination

- `list` returns 50 rows per page. `nextCursor` is `null` on the last page.
- Pass `--cursor <token>` from the previous run to continue. A cursor is bound to the target, resource, and filter; reusing it elsewhere fails with `INVALID_INPUT`.
- A bounded module has no `--cursor`, returns every row at once, and always reports `nextCursor: null`. `reference-contracts list` is bounded.
- In human mode the continuation hint goes to stderr, so stdout stays only the table.

## Exit codes

| Exit | Meaning                                                                                                                                       | Error codes                                                                                                                                                                                              |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Success, including empty results, a no-op write, a cancelled confirmation, and help.                                                          | none                                                                                                                                                                                                     |
| 1    | Unexpected internal failure.                                                                                                                  | `INTERNAL`                                                                                                                                                                                               |
| 2    | Usage error or rejected input payload.                                                                                                        | `USAGE_UNKNOWN_COMMAND`, `USAGE_INVALID_ARGUMENT`, `USAGE_FLAG_NOT_FOR_COMMAND`, `USAGE_TARGET_CONFLICT`, `USAGE_TARGET_REQUIRED`, `USAGE_CONFIRMATION_REQUIRED`, `USAGE_CODE_REQUIRED`, `INVALID_INPUT` |
| 3    | Not logged in, or the login code was rejected.                                                                                                | `NOT_LOGGED_IN`, `LOGIN_CODE_REJECTED`                                                                                                                                                                   |
| 4    | Missing the required permission, or a reference row is protected from the write.                                                              | `FORBIDDEN`, `REFERENCE_IN_USE`                                                                                                                                                                          |
| 5    | The target is unreachable, unconfigured, login-disabled, or the write gate is closed. A write whose response was lost may still have applied. | `TARGET_UNAVAILABLE`, `TARGET_NOT_CONFIGURED`, `LOGIN_DISABLED`, `WRITE_DISABLED`, `CONFIG_NOT_READY`                                                                                                    |
| 6    | The target could not match the requested row.                                                                                                 | `NOT_FOUND`                                                                                                                                                                                              |
| 7    | The write conflicts with the current row or another publication.                                                                              | `CONFLICT`                                                                                                                                                                                               |

## JSON output

`--json` prints exactly one compact line on stdout with a trailing newline; stderr is empty. Help and human mode never emit JSON. `target` is `"prod"` or `"dev"`, or `null` when no target could be resolved (for example a missing write target or a conflict). `command` is `"module.command"`, or `"unknown"` when parsing failed before a command resolved. `message` is the human error line without its `Error: ` prefix. `details` is optional. If the CLI itself fails outside the command dispatcher, it still prints one `INTERNAL` envelope and exits 1, with `target` and `command` best-effort from argv.

Success shape:

<!-- prettier-ignore -->
```json
{"ok":true,"target":"dev","command":"applications.summary","data":{"scope":"active_and_archived","totalCount":14,"years":[{"submissionYear":2026,"count":9},{"submissionYear":2025,"count":5}]}}
```

Failure shape:

<!-- prettier-ignore -->
```json
{"ok":false,"target":"prod","command":"applications.list","error":{"code":"TARGET_NOT_CONFIGURED","message":"The production target is not configured on this machine. Missing: prod.convexUrl in apps/cli/deployments.json. Set it, then try again.","details":{"missing":"prod.convexUrl in apps/cli/deployments.json"}}}
```

`data` per command:

- `auth.login`: `status` (`logged_in` | `already_logged_in`), `name`, `accessLevel` (`user` | `system_admin`), `canManageApplications`, `replacedExistingLogin`.
- `auth.logout`: `status` (`logged_out` | `not_logged_in`).
- `auth.whoami`: `name`, `accessLevel`, `authMethod` (string or null), `canManageApplications`.
- `applications.list`: `view` (`active` | `archived`), `year` (number or null), `totalCount`, `groups[]` with `submissionYear`, `count`, and `applications[]` carrying `applicationId`, `memberId`, `fullName`, `submittedAt`, `submissionYear`, `ageGroupChoice1`, `ageGroupChoice2`, `archivedAt`. Contact numbers and reasons are intentionally absent; use `show`.
- `applications.show`: `applicationId`, `memberId`, `fullName`, `contactNumber`, `submittedAt`, `submissionYear`, `ageGroupChoice1`, `reasonForChoice1`, `ageGroupChoice2`, `reasonForChoice2`, `acknowledgedMottoAndPledge`, `archived`, `archivedAt`, `archivedBy`, `userId`.
- `contacts.list`: `{items, nextCursor, truncated}`. Each item carries `contactId`, `memberId`, `displayName`, `stage`, `status`, `phoneLast4` and `hasAccount`. The full phone and the email never appear in a list row.
- `contacts.show`: the contact detail with the full phone, email, birth year, stage, status, role history, account and candidate link.
- `contacts.create` / `contacts.update`: `{contactId, memberId, possibleDuplicates}`.
- `contacts.archive` / `contacts.unarchive`: `{memberId, contactId, status}`.
- `contacts.link-account` / `contacts.unlink-account`: `{memberId, contactId}`, with `userId` added for `link-account`.
- `applications.summary`: `scope` (always `active_and_archived`), `totalCount`, `years[]` with `submissionYear` and `count`.
- `applications.archive` / `applications.unarchive`: `applicationId`, `archived`, `changed` (`false` for a no-op or a cancellation).
- `review-questions.list` / `show`: the bank row `{id, schemaVersion, generation, state, revision, content}`; list returns `{items, nextCursor}`.
- `programme-content.list` / `show`: the content row `{id, generation, state, revision, content}`; list returns `{items, nextCursor}`.
- `rotations.list` / `show`: `{id, year, slot, evaluationDate, label}`; list returns `{items, nextCursor}`.
- `rotations.create` / `update`: `{rotationId}`. `rotations.delete`: `{rotationId, deleted: true}`.
- `rotations.participants.list`: `{items: [{memberId, contactId, id, applicationId, fullName, ageGroup}]}`. The three ID fields are null when the row has no contact or application. `add`, `add-contact`, `assign`, `set-age-group`: `{participantId}`. `remove`: `{participantId, removed: true}`.
- `review-forms.list`: `{items, nextCursor}`. Each item carries `juniorCommanderMemberId` and `buddyMemberId`, each a string or null. `show`: the form projection with the same two fields. `create` / `update`: `{formId}`. `link`: `{formId, participantId}`.
- Any cancelled write: `{changed: false}`.
- `skill.activate`: `{lines}` with `target` set to `null`.
- `reference-contracts.list`: `{items: [{id, title}], nextCursor: null}`. `reference-contracts show`: `{id, title, value}`.
- Every reference `create` / `update` / `delete` / `publish`: the resulting row, or `{id, deleted: true, revision}` for a delete. `programme-candidates` list rows carry `memberId`, `fullName`, `birthYear` and `batchYears`. Its write results carry `memberId`, `fullName`, `birthYear`, `batchYears`, `possibleDuplicates`, and `createdContact` on create. `show`, `update` and `delete` use member IDs.

`submittedAt`, `createdAt`, `expiresAt`, and `evaluationDate` are raw epoch milliseconds; human dates are formatted in UTC (`YYYY-MM-DD` in lists, `YYYY-MM-DD HH:mm` in detail) so they always agree with the server's UTC values. The target appears only at the envelope top level, never inside `data`. The CLI never prints the login code it reads (from `--code` or the hidden prompt), a stored session id, or the credential file contents, including in `details`. A usage refusal never repeats the rejected module, command, or flag word.

Error codes and `details`:

| Error code                    | When                                                                                                         | `details` keys                                                                                                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `USAGE_UNKNOWN_COMMAND`       | Unknown module or command.                                                                                   | none                                                                                                                                                                                                  |
| `USAGE_INVALID_ARGUMENT`      | Bad value, missing positional, unexpected positional, or a flag missing its value.                           | none                                                                                                                                                                                                  |
| `USAGE_FLAG_NOT_FOR_COMMAND`  | A flag that does not apply to the command, including `--yes` on a read.                                      | none                                                                                                                                                                                                  |
| `USAGE_TARGET_CONFLICT`       | Both `--dev` and `--prod`.                                                                                   | none                                                                                                                                                                                                  |
| `USAGE_TARGET_REQUIRED`       | A write with no target flag.                                                                                 | none                                                                                                                                                                                                  |
| `USAGE_CONFIRMATION_REQUIRED` | A non-interactive write without `--yes`; also any `--json` write without `--yes`.                            | none                                                                                                                                                                                                  |
| `USAGE_CODE_REQUIRED`         | Login with no code and no terminal, or an empty prompt/argument.                                             | none                                                                                                                                                                                                  |
| `INVALID_INPUT`               | An input file is unreadable or malformed, a payload field is invalid, or the server rejected the value.      | none                                                                                                                                                                                                  |
| `INTERNAL`                    | Unexpected failure.                                                                                          | `serverSessionMayBeActive` on a logout that removed the local credential but failed against the server; otherwise none.                                                                               |
| `NOT_LOGGED_IN`               | No stored login, stale session, missing user, unreadable credential, or a credential for another deployment. | `reason` (`no_stored_login` \| `session_not_found` \| `session_deauthorized` \| `user_not_found` \| `stored_login_unusable` \| `stored_login_other_deployment`), `localCredentialRemoved`.            |
| `LOGIN_CODE_REJECTED`         | Invalid or expired code, rate limit, or unknown account.                                                     | `reason` (`invalid_code` \| `code_expired` \| `rate_limited` \| `user_not_found`); `retryAfterSeconds` only for `rate_limited`.                                                                       |
| `FORBIDDEN`                   | The account lacks the required permission.                                                                   | `permission`.                                                                                                                                                                                         |
| `TARGET_UNAVAILABLE`          | Transport failure or timeout. A read changed nothing; a write may or may not have been applied.              | `reason: identity_check_unreachable` when a login was saved but the identity check failed; `writeOutcomeUnknown: true` on a write; `serverSessionMayBeActive` when logout could not reach the server. |
| `TARGET_NOT_CONFIGURED`       | The target URL is missing or invalid.                                                                        | `missing`.                                                                                                                                                                                            |
| `LOGIN_DISABLED`              | Login is disabled on the target.                                                                             | `reason: feature_disabled`.                                                                                                                                                                           |
| `WRITE_DISABLED`              | The deployment has not enabled reference-data writes.                                                        | none                                                                                                                                                                                                  |
| `CONFIG_NOT_READY`            | The target is configured but not ready for this operation.                                                   | none                                                                                                                                                                                                  |
| `REFERENCE_IN_USE`            | A published or otherwise protected row cannot be edited, deleted, or republished.                            | none                                                                                                                                                                                                  |
| `NOT_FOUND`                   | The target could not match the requested row.                                                                | none                                                                                                                                                                                                  |
| `CONFLICT`                    | A stale expected revision, a taken id or generation, or an older publication than the current head.          | `expectedRevision` and `currentRevision` when revision-based; `currentRevision` alone for a taken id.                                                                                                 |

## Timeout / uncertain write

A transport failure or timeout on a read exits 5 and changed nothing. A transport failure or timeout on a write also exits 5, but the write may or may not have been applied; the message says so and the envelope carries `details.writeOutcomeUnknown: true`. Inspect the row with `show <id>` before retrying. A retry with the same payload and the same expected revision is safe when the first attempt applied: the server returns the current row without bumping.

## Targets and the production URL

| Target     | Flag     | URL source                                                       | Default |
| ---------- | -------- | ---------------------------------------------------------------- | ------- |
| production | `--prod` | `apps/cli/deployments.json`, field `prod.convexUrl`              | reads   |
| dev        | `--dev`  | `services/backend/.env.local`, `CONVEX_URL` or `VITE_CONVEX_URL` | no      |

Rules:

- No environment variable selects a target or overrides a URL. The resolver reads exactly one file per target and never falls back to the other target.
- Production accepts only `https://<deployment-name>.convex.cloud` (no path, port, query, fragment, or credentials). Dev additionally accepts `http://localhost[:port]` and `http://127.0.0.1[:port]` for a local `convex dev`.
- A missing or invalid value exits 5 with `TARGET_NOT_CONFIGURED`. `details.missing` is exactly `prod.convexUrl in apps/cli/deployments.json` for production and exactly `CONVEX_URL or VITE_CONVEX_URL in services/backend/.env.local (created by pnpm dev)` for dev.
- The production URL is `https://prestigious-emu-905.convex.cloud`, set in `apps/cli/deployments.json`. Production commands with no stored login exit 3 `NOT_LOGGED_IN`; there is no implicit dev fallback, so dev work uses `--dev`.
- A stored login is bound to the deployment URL it was created against. A credential for another deployment is refused with `NOT_LOGGED_IN` / `stored_login_other_deployment` and is never sent.

How to set the production URL:

1. Open the Convex dashboard and select the project.
2. Switch to the **Production** deployment.
3. Copy the deployment URL from **Settings -> Deployment URL**. It looks like `https://<deployment-name>.convex.cloud`.
4. Set it in `apps/cli/deployments.json`: `{"prod":{"convexUrl":"https://<deployment-name>.convex.cloud"}}`.
5. Never put a deploy key, admin key, or token in that file; the URL is not a secret.

Contrast with migrations: `pnpm migrate` runs against the local dev server unless `CONVEX_DEPLOY_KEY` is set. The two defaults differ on purpose (spec D20); the CLI's production default is not a change to the migration rule.

## Credentials

- One credential per target at `${XDG_CONFIG_HOME:-~/.config}/jcep/credentials/<target>.json`, where `<target>` is `prod` or `dev`. A relative `XDG_CONFIG_HOME` is ignored so the location never depends on the current directory.
- The directory is mode 0700 and the file is mode 0600. The path is outside the repository; never commit or copy the file. It contains a version, the target, the deployment URL, a session id, and the save time. It is a bearer credential, so treat it like a password.
- `auth login` writes the file as soon as `verifyLoginCode` succeeds, bound to the resolved deployment URL, and before the identity check. If that check reports the new session unusable, the file is removed again and the command exits 3; if the check cannot reach the server, the file is kept and the command exits 5 telling you to run `pnpm jcep auth whoami`.
- `auth logout` removes the file, also when the server is unreachable (exit 5 warns that the server session may still be active).
- A command that needs a live session removes a credential the server rejects, with compare-and-delete, then exits 3. `auth login` removes a stale stored login, says so, and continues to the code prompt instead.
- A corrupt or insecure file, or one bound to another deployment, fails those session commands before any network call (`stored_login_unusable` or `stored_login_other_deployment`); `auth login` overwrites it and `auth logout` deletes it, reporting `Not logged in to <label>.` (`<label>` is `production` or `dev`).
- The CLI never prints the file contents or the session id.

## Known gaps

- Sessions have no expiry. A stored login keeps working until logout or server-side deauthorization; treat the credential file as a password.
- There is no web UI to revoke a session. `auth logout` ends only the session stored on this machine; if the machine or file is lost, ask the project owner to revoke the server session.
- `applications summary` counts archived records too (`scope: active_and_archived`). Use `applications list --archived` when archive state matters.
- `--code` lands in shell history. Prefer the hidden prompt; codes are single-use and expire after one minute, but the shell still records the argument.
- A review form pinned to a generation above 1 refuses a legacy client with `UPGRADE_REQUIRED`; that client must be upgraded before it can read or write the form.
- Adapter typing is looser than the generated schema. `services/backend/convex/_generated/dataModel` exposes `_id: string` for query results, so a `Doc<'jcepApplications'>`-typed adapter with the branded `Id<'jcepApplications'>` does not typecheck. `apps/cli/src/adapters/convexBackend.ts` projects through a local `ApplicationSource` interface instead; tightening this is deferred.

## Adding a module

1. Create `apps/cli/src/modules/<name>.ts` exporting a `ModuleSpec`; use `referenceModule()` from `apps/cli/src/modules/referenceCommands.ts` for a new operator resource. It owns list/show/create/update/delete, `--cursor`, `--input`, `--expect-revision`, `--publish` when `publishable`, confirmation, sanitised failures, and the one-line JSON envelope.
2. Declare every flag on the `CommandSpec`. Global flags stay global; do not add module-specific globals.
3. Set `changesData: true` for any command that mutates; the dispatcher then enforces the explicit target, confirmation, and `--yes` policy for free.
4. If the module needs a new backend operation, add the method to `apps/cli/src/ports/JcepBackend.ts`, implement it in `apps/cli/src/adapters/convexBackend.ts`, and extend the fakes under `apps/cli/tests/support/`.
5. Put user-facing sentences in the module's `copy.ts`; command logic holds no prose. Fixed layout labels and help headings may stay in the help or renderer code, and dispatcher-wide copy stays in `apps/cli/src/core/copy.ts`.
6. If the module introduces a new error code, add it to `ErrorCode` and `EXIT_CODE_BY_ERROR` in `apps/cli/src/core/types.ts`. The record is exhaustive, so an unmapped code fails typecheck.
7. Register the module in `apps/cli/src/modules/index.ts`; array order is help order.
8. Add command tests under `apps/cli/tests/` using `runCli` and the existing fakes.

```ts
// apps/cli/src/modules/example/index.ts
import type { ModuleSpec } from '../../core/registry';
import { pingCommand } from './ping';

export const exampleModule: ModuleSpec = {
  name: 'example',
  summary: 'Say hello.',
  commands: [pingCommand],
  helpFooter: [],
};
```

```ts
// apps/cli/src/modules/example/ping.ts
import type { CommandResult, CommandSpec } from '../../core/registry';

export const pingCommand: CommandSpec = {
  name: 'ping',
  summary: 'Print one line.',
  changesData: false,
  run: async (): Promise<CommandResult> => ({
    data: { pong: true },
    stdout: ['pong'],
  }),
};
```

```ts
// apps/cli/src/modules/index.ts
import { applicationsModule } from './applications';
import { authModule } from './auth';
import { exampleModule } from './example';
import type { ModuleSpec } from '../core/registry';

/** Registered modules; order is the help order. */
export const MODULES: readonly ModuleSpec[] = [authModule, exampleModule, applicationsModule];
```

A new module must not edit `core/run.ts`, `core/argv.ts`, or another module's command files. That boundary is what keeps the CLI scalable (D19): adding a module is a new file plus one registration line.

## Agent usage

Agents run `pnpm -s jcep ... --json` so pnpm adds no status lines; parse the single stdout line, rely on the exit code, and never scrape human output. Reads target production by default; use `--dev` when testing features. Pass `--yes` only when the task explicitly asked for that change. Never run a write without a target flag. Keep login codes out of command history by using the prompt. Do not treat exit 3 as a crash: log in first or switch target. Do not treat exit 5 as a retry loop for a missing URL: report the missing configuration. Do not treat exit 5 on a write as a definite failure: inspect with `show <id>` first.
