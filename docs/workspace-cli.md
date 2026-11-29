# Workspace CLI

`pnpm -s jcep` is the workspace operator CLI: it talks to real Convex deployments, not to fakes or a test harness. It lives in `apps/cli` (package `@workspace/cli`, `private: true`, no `bin`, no build step, no global install). The root `package.json` script `jcep` runs `bun apps/cli/src/main.ts`, so run every command from the repository root.

Production is the default target for reads; writes need an explicit `--prod` or `--dev` plus confirmation. Agent rules are in [AGENTS.md](../AGENTS.md#workspace-cli).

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

`apps/cli/deployments.json` currently has `"prod": { "convexUrl": null }`, so production commands exit 5 with `TARGET_NOT_CONFIGURED` until the user sets the URL. Reads default to production, so run the `--json` read without a target only after that URL is set.

`pnpm -s` suppresses pnpm's own status lines, which matters when stdout must stay a single JSON line.

## Modules and commands

| Module         | Summary                                                 |
| -------------- | ------------------------------------------------------- |
| `auth`         | Log in, log out, and show who you are.                  |
| `applications` | List, show, count, archive, and unarchive applications. |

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

`show` exposes personal data; do not paste its output into shared logs or reports. `list` deliberately omits contact numbers and reasons. Login is per target: a production login is never used for dev and vice versa.

> If an archive or unarchive loses its response, the command exits 5 and says the change may or may not have been applied; check with `pnpm -s jcep applications show <applicationId>` (add `--dev` for dev) before retrying.

## Global flags

| Flag           | Meaning                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| `--prod`       | Target the production deployment. This is the default for reads.                                       |
| `--dev`        | Target the dev deployment, which reads its URL from `services/backend/.env.local`.                     |
| `--json`       | Print exactly one JSON line on stdout and nothing on stderr. Help stays human text even with `--json`. |
| `--yes`        | Skip the archive/unarchive confirmation. Rejected on commands that never confirm.                      |
| `-h`, `--help` | Print root help (with a module: module help) and exit 0.                                               |

`--prod` and `--dev` together exit 2; a write with neither exits 2; a non-interactive write without `--yes` exits 2, and under `--json` it exits 2 even in a terminal.

## Targets and the production URL

| Target     | Flag     | URL source                                                       | Default |
| ---------- | -------- | ---------------------------------------------------------------- | ------- |
| production | `--prod` | `apps/cli/deployments.json`, field `prod.convexUrl`              | reads   |
| dev        | `--dev`  | `services/backend/.env.local`, `CONVEX_URL` or `VITE_CONVEX_URL` | no      |

Rules:

- No environment variable selects a target or overrides a URL. The resolver reads exactly one file per target and never falls back to the other target.
- Production accepts only `https://<deployment-name>.convex.cloud` (no path, port, query, fragment, or credentials). Dev additionally accepts `http://localhost[:port]` and `http://127.0.0.1[:port]` for a local `convex dev`.
- A missing or invalid value exits 5 with `TARGET_NOT_CONFIGURED`. `details.missing` is exactly `prod.convexUrl in apps/cli/deployments.json` for production and exactly `CONVEX_URL or VITE_CONVEX_URL in services/backend/.env.local (created by pnpm dev)` for dev.
- A stored login is bound to the deployment URL it was created against. A credential for another deployment is refused with `NOT_LOGGED_IN` / `stored_login_other_deployment` and is never sent.

How to set the production URL:

1. Open the Convex dashboard and select the project.
2. Switch to the **Production** deployment.
3. Copy the deployment URL from **Settings -> Deployment URL**. It looks like `https://<deployment-name>.convex.cloud`.
4. Set it in `apps/cli/deployments.json`: `{"prod":{"convexUrl":"https://<deployment-name>.convex.cloud"}}`.
5. Never put a deploy key, admin key, or token in that file; the URL is not a secret.

Contrast with migrations: `pnpm migrate` runs against the local dev server unless `CONVEX_DEPLOY_KEY` is set. The two defaults differ on purpose (spec D20); the CLI's production default is not a change to the migration rule.

## Exit codes

| Exit | Meaning                                                                                                                                      | Error codes                                                                                                                                                                             |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Success, including empty results, a no-op write, a cancelled confirmation, and help.                                                         | none                                                                                                                                                                                    |
| 1    | Unexpected internal failure.                                                                                                                 | `INTERNAL`                                                                                                                                                                              |
| 2    | Usage error, refused before any deployment or credential access.                                                                             | `USAGE_UNKNOWN_COMMAND`, `USAGE_INVALID_ARGUMENT`, `USAGE_FLAG_NOT_FOR_COMMAND`, `USAGE_TARGET_CONFLICT`, `USAGE_TARGET_REQUIRED`, `USAGE_CONFIRMATION_REQUIRED`, `USAGE_CODE_REQUIRED` |
| 3    | Not logged in, or the login code was rejected.                                                                                               | `NOT_LOGGED_IN`, `LOGIN_CODE_REJECTED`                                                                                                                                                  |
| 4    | Missing the `applications:manage` permission.                                                                                                | `FORBIDDEN`                                                                                                                                                                             |
| 5    | The target is unreachable, unconfigured, or has login disabled. An archive or unarchive whose response was lost may still have been applied. | `TARGET_UNAVAILABLE`, `TARGET_NOT_CONFIGURED`, `LOGIN_DISABLED`                                                                                                                         |
| 6    | Application not found (including a malformed ID).                                                                                            | `NOT_FOUND`                                                                                                                                                                             |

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
- `applications.list`: `view` (`active` | `archived`), `year` (number or null), `totalCount`, `groups[]` with `submissionYear`, `count`, and `applications[]` carrying `applicationId`, `fullName`, `submittedAt`, `submissionYear`, `ageGroupChoice1`, `ageGroupChoice2`, `archivedAt`. Contact numbers and reasons are intentionally absent; use `show`.
- `applications.show`: `applicationId`, `fullName`, `contactNumber`, `submittedAt`, `submissionYear`, `ageGroupChoice1`, `reasonForChoice1`, `ageGroupChoice2`, `reasonForChoice2`, `acknowledgedMottoAndPledge`, `archived`, `archivedAt`, `archivedBy`, `userId`.
- `applications.summary`: `scope` (always `active_and_archived`), `totalCount`, `years[]` with `submissionYear` and `count`.
- `applications.archive` / `applications.unarchive`: `applicationId`, `archived`, `changed` (`false` for a no-op or a cancellation).

`submittedAt` and `archivedAt` are raw epoch milliseconds; human dates are formatted in UTC (`YYYY-MM-DD` in `list`, `YYYY-MM-DD HH:mm` in `show`) so they always agree with the server's UTC `submissionYear`, and no formatting is locale-dependent. The target appears only at the envelope top level, never inside `data`. The CLI never prints the login code it reads (from `--code` or the hidden prompt), a stored session id, or the credential file contents, including in `details`. A usage refusal never repeats the rejected module, command, or flag word.

Error codes and `details`:

| Error code                    | When                                                                                                            | `details` keys                                                                                                                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `USAGE_UNKNOWN_COMMAND`       | Unknown module or command.                                                                                      | none                                                                                                                                                                                       |
| `USAGE_INVALID_ARGUMENT`      | Bad value, missing positional, unexpected positional, or a flag missing its value.                              | none                                                                                                                                                                                       |
| `USAGE_FLAG_NOT_FOR_COMMAND`  | A flag that does not apply to the command, including `--yes` on a read.                                         | none                                                                                                                                                                                       |
| `USAGE_TARGET_CONFLICT`       | Both `--dev` and `--prod`.                                                                                      | none                                                                                                                                                                                       |
| `USAGE_TARGET_REQUIRED`       | A write with no target flag.                                                                                    | none                                                                                                                                                                                       |
| `USAGE_CONFIRMATION_REQUIRED` | A non-interactive write without `--yes`; also any `--json` write without `--yes`.                               | none                                                                                                                                                                                       |
| `USAGE_CODE_REQUIRED`         | Login with no code and no terminal, or an empty prompt/argument.                                                | none                                                                                                                                                                                       |
| `INTERNAL`                    | Unexpected failure.                                                                                             | `serverSessionMayBeActive` on a logout that removed the local credential but failed against the server; otherwise none.                                                                    |
| `NOT_LOGGED_IN`               | No stored login, stale session, missing user, unreadable credential, or a credential for another deployment.    | `reason` (`no_stored_login` \| `session_not_found` \| `session_deauthorized` \| `user_not_found` \| `stored_login_unusable` \| `stored_login_other_deployment`), `localCredentialRemoved`. |
| `LOGIN_CODE_REJECTED`         | Invalid or expired code, rate limit, or unknown account.                                                        | `reason` (`invalid_code` \| `code_expired` \| `rate_limited` \| `user_not_found`); `retryAfterSeconds` only for `rate_limited`.                                                            |
| `FORBIDDEN`                   | The account lacks the required permission.                                                                      | `permission` (currently `applications:manage`).                                                                                                                                            |
| `TARGET_UNAVAILABLE`          | Transport failure or timeout. A read changed nothing; an archive or unarchive may or may not have been applied. | `reason: identity_check_unreachable` when a login was saved but the identity check failed; `serverSessionMayBeActive` when logout could not reach the server; otherwise none.              |
| `TARGET_NOT_CONFIGURED`       | The target URL is missing or invalid.                                                                           | `missing`.                                                                                                                                                                                 |
| `LOGIN_DISABLED`              | Login is disabled on the target.                                                                                | `reason: feature_disabled`.                                                                                                                                                                |
| `NOT_FOUND`                   | The application does not exist, including a malformed ID.                                                       | none                                                                                                                                                                                       |

## Credentials

- One credential per target at `${XDG_CONFIG_HOME:-~/.config}/jcep/credentials/<target>.json`, where `<target>` is `prod` or `dev`. A relative `XDG_CONFIG_HOME` is ignored so the location never depends on the current directory.
- The directory is mode 0700 and the file is mode 0600. The path is outside the repository; never commit or copy the file. It contains a version, the target, the deployment URL, a session id, and the save time. It is a bearer credential, so treat it like a password.
- `auth login` writes the file as soon as `verifyLoginCode` succeeds, bound to the resolved deployment URL, and before the identity check. If that check reports the new session unusable, the file is removed again and the command exits 3; if the check cannot reach the server, the file is kept and the command exits 5 telling you to run `pnpm jcep auth whoami`.
- `auth logout` removes the file, also when the server is unreachable (exit 5 warns that the server session may still be active).
- A command that needs a live session (`whoami` and every `applications` command) removes a credential the server rejects, with compare-and-delete, then exits 3. `auth login` removes a stale stored login, says so, and continues to the code prompt instead.
- A corrupt or insecure file, or one bound to another deployment, fails those session commands before any network call (`stored_login_unusable` or `stored_login_other_deployment`); `auth login` overwrites it and `auth logout` deletes it, reporting `Not logged in to <label>.` (`<label>` is `production` or `dev`).
- The CLI never prints the file contents or the session id.

## Adding a module

1. Create `apps/cli/src/modules/<name>/index.ts` exporting a `ModuleSpec`; create one file per command exporting a `CommandSpec`.
2. Declare every flag on the `CommandSpec`. Global flags stay global; do not add module-specific globals.
3. Set `changesData: true` for any command that mutates; the dispatcher then enforces the explicit target, confirmation, and `--yes` policy for free.
4. If the module needs a new backend operation, add the method to `apps/cli/src/ports/JcepBackend.ts`, implement it in `apps/cli/src/adapters/convexBackend.ts`, and extend the fakes under `apps/cli/tests/support/`.
5. Put user-facing sentences in the module's `copy.ts`; command logic holds no prose. Fixed layout labels and help headings may stay in the help or renderer code, and dispatcher-wide copy stays in `apps/cli/src/core/copy.ts`.
6. If the module introduces a new error code, add it to `ErrorCode` and `EXIT_CODE_BY_ERROR` in `apps/cli/src/core/types.ts`. The record is exhaustive, so an unmapped code fails typecheck.
7. Register the module in `apps/cli/src/modules/index.ts`; array order is help order.
8. Add command tests under `apps/cli/tests/<name>/` using `runCli` and the existing fakes.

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

A new module must not edit `core/run.ts`, `core/argv.ts`, or another module's command files. That boundary is what keeps the CLI scalable (D19): adding a module is a new folder plus one registration line.

## Known gaps

- Sessions have no expiry. A stored login keeps working until logout or server-side deauthorization; treat the credential file as a password.
- There is no web UI to revoke a session. `auth logout` ends only the session stored on this machine; if the machine or file is lost, ask the project owner to revoke the server session.
- The web app's age-group labels disagree: `RK` is `Rangers Kids` in the application detail and `Ranger Kids` in the review filter. The CLI therefore prints the stored codes `RK`, `DR`, `AR`, `ER` and never a label.
- `applications summary` counts archived records too (`scope: active_and_archived`). Use `applications list --archived` when archive state matters.
- `--code` lands in shell history. Prefer the hidden prompt; codes are single-use and expire after one minute, but the shell still records the argument.
- Adapter typing is looser than the generated schema. `services/backend/convex/_generated/dataModel` exposes `_id: string` for query results, so a `Doc<'jcepApplications'>`-typed adapter with the branded `Id<'jcepApplications'>` does not typecheck. `apps/cli/src/adapters/convexBackend.ts` projects through a local `ApplicationSource` interface instead; tightening this is deferred.

## Agent usage

Agents run `pnpm -s jcep ... --json` so pnpm adds no status lines; parse the single stdout line, rely on the exit code, and never scrape human output. Reads target production by default; use `--dev` when testing features. Pass `--yes` only when the task explicitly asked for that change. Never run a write without a target flag. Keep login codes out of command history by using the prompt. Do not treat exit 3 as a crash: log in first or switch target. Do not treat exit 5 as a retry loop for a missing URL: report the missing configuration.
