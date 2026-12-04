# Development Guidelines

A quick reference for working with the Next.js + Convex monorepo.

---

## Architecture

- **apps/webapp** — Next.js frontend application
  - `src/application/` — App-specific frontend code (see [README](apps/webapp/src/application/README.md))
- **apps/cli** — Workspace operator CLI (`pnpm jcep <module> <command>`); see [docs/workspace-cli.md](docs/workspace-cli.md).
- **services/backend** — Convex backend
  - `application/` — App-specific backend code (see [README](services/backend/application/README.md))
- **docs** — Project documentation
  - `application/` — App-specific documentation (see [README](docs/application/README.md))

---

## Frontend (apps/webapp)

### Theming & Dark Mode

Use semantic, theme-aware colors — never hard-coded light-only values.

See **[docs/application/design/theme.md](docs/application/design/theme.md)** — the source of truth for color tokens, dark-mode variants, and testing guidance.

### UI Components & Icons

- **Components**: ShadCN UI with **Base UI** backend (`base-vega` style in `apps/webapp/components.json`)
- **Primitives**: `@base-ui/react` (not Radix UI)
- **Icons**: lucide-react, react-icons

**Add a new ShadCN component:**

```bash
cd apps/webapp && npx shadcn@latest add <component-name>
```

**Migrating from Radix-based shadcn (downstream forks):**

See **[docs/developer/shadcn-base-ui-migration.md](docs/developer/shadcn-base-ui-migration.md)** — strategy, API changes (`asChild` removal, data-attribute selectors), and a playbook for older apps.

### Next.js App Router

The `params` prop is a Promise — must await it:

```tsx
export default async function MyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <div>{id}</div>;
}
```

### Reactive local state (Legend State)

For **real-time local stores** and coordination that would otherwise use `useEffect` to sync Convex data into `useState`, use [Legend State signals](docs/developer/legend-state-signals.md) (`observable` / `computed` / `useObserve`) — keep Convex as server SSOT and `useEffect` for DOM/timers only.

### Authentication (Frontend)

Use session-aware hooks from convex-helpers:

```tsx
import { useSessionQuery, useSessionMutation } from 'convex-helpers/react/sessions';

const data = useSessionQuery(api.my.query);
const mutate = useSessionMutation(api.my.mutation);
```

---

## Backend (services/backend)

### Authentication

All authenticated Convex functions require `SessionIdArg`:

```ts
import { SessionIdArg } from 'convex-helpers/server/sessions';

export const myQuery = query({
  args: { ...SessionIdArg /* other args */ },
  handler: async (ctx, args) => {
    // Authenticated
  },
});
```

### Feature Flags

Configured in `services/backend/config/featureFlags.ts`.

When adding flags:

- Use safe defaults (off/false)
- Keep reads centralized and typed
- Plan migration path for removal

---

## Core Principles

### Code Approach

**Size of changes**: For complex work, prefer incremental changes or create new code and migrate. Large migrations need a plan — verify as you go.

**Performance**: Use indexes for large volume lookups or ordered columns. In Convex, computations run in the DB — n+1 queries are often fine.

**Naming**: Function names should match their actions. Mutations: `create`, `write`, `update`. Queries: `get`, `list`, `fetch`. No mutations in "get" methods.

### DAFT Abstraction Principles

- **Dimensionality**: High-dimension problems (UI layer) can't be solved by abstraction alone
- **Atomicity**: One responsibility per abstraction
- **Friction**: Good defaults with few props beat many mandatory props
- **Testing**: Simple functions are easier to test than complex classes

---

## Common Tasks

### Running the Project

```bash
# Start dev server
pnpm dev

# Run initial setup
pnpm setup
```

### Database migrations

Run pending Convex data migrations as a **one-off command** while `pnpm dev` is already running — do not restart the dev server.

```bash
# From repo root (local dev — same logic as production CI)
pnpm migrate
```

- Uses `scripts/migrate-lib.ts` → `migrations:runAll`.
- Local when `CONVEX_DEPLOY_KEY` is unset; production when set (CI only).
- Idempotent — safe to re-run.

### Testing

```bash
# Run all tests
pnpm test

# Watch mode
pnpm test:watch
```

### Type Checking & Linting

```bash
# Type check both apps
pnpm typecheck

# Lint with fixes
pnpm lint:fix

# Format code
pnpm format:fix
```

### Turbo Commands

```bash
# Run a target on specific project
turbo run dev --filter=webapp
turbo run typecheck --filter=backend

# Run many targets
turbo run test --filter=webapp --filter=backend
```

## Workspace CLI

`pnpm -s jcep <module> <command> [options]` is the workspace operator CLI. It talks to a real Convex deployment; it is not a test harness. Full reference: [docs/workspace-cli.md](docs/workspace-cli.md).

- Run `pnpm jcep skill activate` for the JCEP operator guide.
- The jcep CLI reads production by default. Writes need `--prod` or `--dev`.
- Use `--dev` when testing features.
- Agents: run `pnpm -s jcep ... --json`. Plain `pnpm` prints its own status lines on stdout.
- Agents pass `--yes` only when the task asked for that change.
- Pass login codes with the prompt. `--code` is visible in shell history.
- Production URL lives in `apps/cli/deployments.json`; dev uses `services/backend/.env.local`.

`pnpm migrate` runs against the local dev server unless `CONVEX_DEPLOY_KEY` is set. The two defaults differ on purpose: migrations are a developer task that must not touch live data by accident, while the CLI is an operator tool whose reads target the live deployment.

---

## Project Structure

```
next-convex-starter-app/
├── apps/webapp/           # Next.js frontend
│   └── src/application/   # App-specific frontend code
├── services/backend/      # Convex backend
│   └── application/       # App-specific backend code
├── docs/                  # Documentation
│   └── application/       # App-specific documentation
└── scripts/               # Utility scripts
```
