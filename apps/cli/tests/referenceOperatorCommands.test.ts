import { describe, expect, it } from 'vitest';

import { createFakeBackend } from './support/fakeBackend';
import type {
  FakeBackend,
  FakeBackendMethod,
  FakeContract,
  FakeIdentity,
  FakeInvite,
  FakeRotation,
  FakeServerState,
} from './support/fakeBackend';
import { createFakeCredentialStore } from './support/fakeCredentialStore';
import type { FakeCredentialStore } from './support/fakeCredentialStore';
import { runCli } from './support/harness';
import type { HarnessOptions } from './support/harness';
import { MODULES } from '../src/modules/index';
import { invitesModule } from '../src/modules/invites';
import { referenceContractsModule } from '../src/modules/referenceContracts';
import { rotationsModule } from '../src/modules/rotations';
import type { BackendFailureKind } from '../src/ports/JcepBackend';

const SESSION_ID = 'session-operator-0001';
const SAVED_AT = 1_690_000_000_000;
const DEV_URL = 'https://dev.convex.cloud';

const OPERATOR: FakeIdentity = {
  userId: 'users_operator_projection',
  name: 'Sam Tan',
  accessLevel: 'system_admin',
  authMethod: 'login_code',
  permissions: ['rotations:manage', 'invites:manage', 'settings:read'],
};

function rotation(id: string, year: number, slot: number): FakeRotation {
  return { id, year, slot, evaluationDate: year * 1000 + slot, label: `${year} Rotation ${slot}` };
}

const INVITES: FakeInvite[] = [
  { id: 'invite-a', createdAt: 3, expiresAt: null, status: 'active' },
  { id: 'invite-b', createdAt: 2, expiresAt: 1000, status: 'expired' },
  { id: 'invite-c', createdAt: 1, expiresAt: null, status: 'disabled' },
];

const CONTRACTS: FakeContract[] = [
  { id: 'permissions', title: 'Permission keys', value: { permissions: [] } },
  { id: 'branding', title: 'Deployment branding', value: { name: 'JCEP' } },
];

function seedState(): FakeServerState {
  return {
    sessions: { [SESSION_ID]: OPERATOR },
    codes: {},
    applications: [],
    candidates: [],
    rotations: [
      rotation('rotation-2026-1', 2026, 1),
      rotation('rotation-2025-2', 2025, 2),
      rotation('rotation-2025-1', 2025, 1),
    ],
    invites: INVITES,
    contracts: CONTRACTS,
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
}

interface Harness {
  backend: FakeBackend;
  credentials: FakeCredentialStore;
  run(argv: readonly string[], options?: HarnessOptions): ReturnType<typeof runCli>;
}

function createHarness(
  options: {
    state?: FakeServerState;
    failures?: Partial<Record<FakeBackendMethod, BackendFailureKind>>;
  } = {}
): Harness {
  const backend = createFakeBackend({
    state: options.state ?? seedState(),
    failures: options.failures,
  });
  const credentials = createFakeCredentialStore({
    files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
  });
  return {
    backend,
    credentials,
    run: (argv, runOptions = {}) =>
      runCli(argv, { modules: MODULES, backend, credentials, ...runOptions }),
  };
}

function envelope(stdout: readonly string[]): Record<string, unknown> {
  expect(stdout).toHaveLength(1);
  return JSON.parse(stdout[0]) as Record<string, unknown>;
}

function errorEnvelope(stdout: readonly string[]): {
  code: string;
  message: string;
  details?: Record<string, unknown>;
} {
  return envelope(stdout).error as {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

describe('rotations: list and show', () => {
  it('lists in year and slot descending order and filters by year', async () => {
    const harness = createHarness();
    const listed = await harness.run(['rotations', 'list', '--dev', '--json']);
    expect(listed.exitCode).toBe(0);
    const data = envelope(listed.stdout).data as { items: FakeRotation[]; nextCursor: null };
    expect(data.items.map((row) => row.id)).toEqual([
      'rotation-2026-1',
      'rotation-2025-2',
      'rotation-2025-1',
    ]);
    expect(data.nextCursor).toBeNull();

    const filtered = await harness.run(['rotations', 'list', '--year', '2025', '--dev', '--json']);
    expect(
      (envelope(filtered.stdout).data as { items: FakeRotation[] }).items.map((row) => row.id)
    ).toEqual(['rotation-2025-2', 'rotation-2025-1']);
  });

  it('pages 51 rotations with a cursor and prints the hint on stderr', async () => {
    const state = seedState();
    state.rotations = Array.from({ length: 51 }, (_, index) =>
      rotation(`rotation-${index}`, 2025, (index % 4) + 1)
    );
    const harness = createHarness({ state });
    const first = await harness.run(['rotations', 'list', '--dev', '--json']);
    const firstData = envelope(first.stdout).data as {
      items: unknown[];
      nextCursor: string | null;
    };
    expect(firstData.items).toHaveLength(50);
    expect(firstData.nextCursor).toBe('50');

    const second = await harness.run(['rotations', 'list', '--cursor', '50', '--dev', '--json']);
    expect(
      (envelope(second.stdout).data as { items: unknown[]; nextCursor: null }).items
    ).toHaveLength(1);

    const hint = await harness.run(['rotations', 'list', '--dev']);
    expect(hint.stderr).toContain('More rows: pnpm jcep rotations list --cursor "50" --dev');
  });

  it('returns one rotation and NOT_FOUND for an unknown or malformed id', async () => {
    const harness = createHarness();
    const found = await harness.run(['rotations', 'show', 'rotation-2025-1', '--dev', '--json']);
    expect(found.exitCode).toBe(0);
    expect(envelope(found.stdout).data).toEqual(rotation('rotation-2025-1', 2025, 1));

    const unknown = await harness.run(['rotations', 'show', 'nope', '--dev', '--json']);
    expect(unknown.exitCode).toBe(6);
    expect(errorEnvelope(unknown.stdout).code).toBe('NOT_FOUND');
  });

  it('reports FORBIDDEN with the permission when rotations:manage is missing', async () => {
    const harness = createHarness({ failures: { listReference: 'forbidden' } });
    const result = await harness.run(['rotations', 'list', '--dev', '--json']);
    expect(result.exitCode).toBe(4);
    expect(errorEnvelope(result.stdout)).toMatchObject({
      code: 'FORBIDDEN',
      details: { permission: 'rotations:manage' },
    });
  });
});

describe('invites: list and show', () => {
  it('lists createdAt descending with exactly the four projection fields', async () => {
    const harness = createHarness();
    const listed = await harness.run(['invites', 'list', '--dev', '--json']);
    expect(listed.exitCode).toBe(0);
    const data = envelope(listed.stdout).data as { items: Record<string, unknown>[] };
    expect(data.items.map((row) => row.id)).toEqual(['invite-a', 'invite-b', 'invite-c']);
    for (const row of data.items) {
      expect(Object.keys(row).sort()).toEqual(['createdAt', 'expiresAt', 'id', 'status']);
    }
  });

  it('shows one invite and NOT_FOUND for an unknown id', async () => {
    const harness = createHarness();
    const found = await harness.run(['invites', 'show', 'invite-a', '--dev', '--json']);
    expect(found.exitCode).toBe(0);
    expect(envelope(found.stdout).data).toEqual(INVITES[0]);

    const missing = await harness.run(['invites', 'show', 'missing', '--dev', '--json']);
    expect(missing.exitCode).toBe(6);
    expect(errorEnvelope(missing.stdout).code).toBe('NOT_FOUND');
  });

  it('reports FORBIDDEN with the permission when invites:manage is missing', async () => {
    const harness = createHarness({ failures: { listReference: 'forbidden' } });
    const result = await harness.run(['invites', 'list', '--dev', '--json']);
    expect(result.exitCode).toBe(4);
    expect(errorEnvelope(result.stdout)).toMatchObject({
      code: 'FORBIDDEN',
      details: { permission: 'invites:manage' },
    });
  });
});

describe('reference-contracts: list and show', () => {
  it('lists id and title only, with no cursor', async () => {
    const harness = createHarness();
    const listed = await harness.run(['reference-contracts', 'list', '--dev', '--json']);
    expect(listed.exitCode).toBe(0);
    expect(envelope(listed.stdout).data).toEqual({
      items: CONTRACTS.map((contract) => ({ id: contract.id, title: contract.title })),
      nextCursor: null,
    });
    expect(harness.backend.calls.find((call) => call.method === 'listReference')?.args).toEqual([
      SESSION_ID,
      'reference-contracts',
      { cursor: null },
    ]);
  });

  it('shows the full contract value', async () => {
    const harness = createHarness();
    const shown = await harness.run([
      'reference-contracts',
      'show',
      'permissions',
      '--dev',
      '--json',
    ]);
    expect(shown.exitCode).toBe(0);
    expect(envelope(shown.stdout).data).toEqual(CONTRACTS[0]);

    const missing = await harness.run([
      'reference-contracts',
      'show',
      'unknown',
      '--dev',
      '--json',
    ]);
    expect(missing.exitCode).toBe(6);
    expect(errorEnvelope(missing.stdout).code).toBe('NOT_FOUND');
  });

  it('reports FORBIDDEN with the permission when settings:read is missing', async () => {
    const harness = createHarness({ failures: { listReference: 'forbidden' } });
    const result = await harness.run(['reference-contracts', 'list', '--dev', '--json']);
    expect(result.exitCode).toBe(4);
    expect(errorEnvelope(result.stdout)).toMatchObject({
      code: 'FORBIDDEN',
      details: { permission: 'settings:read' },
    });
  });
});

describe('read-only modules register no write commands', () => {
  it('rotations, invites and reference-contracts expose only list and show', () => {
    for (const module of [rotationsModule, invitesModule, referenceContractsModule]) {
      expect(module.commands.map((command) => command.name)).toEqual(['list', 'show']);
    }
  });
});
