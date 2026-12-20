import { describe, expect, it } from 'vitest';

import { MODULES } from '../../src/modules/index';
import type {
  AccountLinkRow,
  BackendFailureKind,
  ContactDetail,
  ContactRow,
} from '../../src/ports/JcepBackend';
import type {
  FakeBackend,
  FakeBackendMethod,
  FakeBackendOptions,
  FakeIdentity,
  FakeServerState,
} from '../support/fakeBackend';
import { createFakeBackend, FAKE_CONTACT_ID, FAKE_CONTACT_MEMBER_ID } from '../support/fakeBackend';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';
import type { FakeCredentialStore } from '../support/fakeCredentialStore';
import { runCli } from '../support/harness';
import type { HarnessResult } from '../support/harness';

const SESSION_ID = 'session-contacts-operator-01';
const SAVED_AT = 1_690_000_000_000;
const DEV_URL = 'https://dev.convex.cloud';

const OPERATOR: FakeIdentity = {
  userId: 'users_contacts_operator',
  name: 'Sam Tan',
  accessLevel: 'user',
  authMethod: 'login_code',
  permissions: ['directory:manage'],
};

const MEMBER_ID = 'M00042';

function seedState(): FakeServerState {
  return {
    sessions: { [SESSION_ID]: OPERATOR },
    codes: {},
    applications: [],
    rotations: [],
    contracts: [],
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
}

interface HarnessOverrides {
  backend?: FakeBackendOptions['overrides'];
  failures?: Partial<Record<FakeBackendMethod, BackendFailureKind>>;
  stdinIsTTY?: boolean;
}

interface Harness {
  backend: FakeBackend;
  credentials: FakeCredentialStore;
  run(argv: readonly string[]): Promise<HarnessResult>;
}

/** Real registry, stored dev login, fake backend. One harness per test. */
function createHarness(overrides: HarnessOverrides = {}): Harness {
  const backend = createFakeBackend({
    state: seedState(),
    overrides: overrides.backend,
    failures: overrides.failures,
  });
  const credentials = createFakeCredentialStore({
    files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
  });
  return {
    backend,
    credentials,
    run: (argv) =>
      runCli(argv, {
        modules: MODULES,
        backend,
        credentials,
        stdinIsTTY: overrides.stdinIsTTY,
      }),
  };
}

function envelope(stdout: readonly string[]): {
  ok: boolean;
  target: string | null;
  command: string;
  data?: Record<string, unknown>;
  error?: { code: string; message: string; details?: Record<string, unknown> };
} {
  expect(stdout).toHaveLength(1);
  return JSON.parse(stdout[0]) as ReturnType<typeof envelope>;
}

function contactRow(): ContactRow {
  return {
    contactId: FAKE_CONTACT_ID,
    memberId: MEMBER_ID,
    displayName: 'Jane Tan',
    stage: 'commander',
    status: 'active',
    phoneLast4: '1234',
    hasAccount: true,
    tags: [],
  };
}

function contactDetail(): ContactDetail {
  return {
    contactId: FAKE_CONTACT_ID,
    memberId: MEMBER_ID,
    displayName: 'Jane Tan',
    phone: '+65 9123 4567',
    email: 'jane@example.com',
    birthYear: 2008,
    stage: 'commander',
    status: 'active',
    mergedIntoMemberId: null,
    roles: [
      { role: 'commander', startedAt: Date.UTC(2026, 0, 1), endedAt: null, source: 'promotion' },
    ],
    account: { name: 'Jane Tan', email: 'jane@example.com' },
    tags: [
      { namespace: 'jcep_batch', value: '2027', startedAt: 1, endedAt: null },
      { namespace: 'jcep_batch', value: '2026', startedAt: 1, endedAt: 2 },
    ],
    legacyCandidateId: 'cand-032',
  };
}

function account(userId: string): AccountLinkRow {
  return { userId, name: 'Jane Tan', email: 'jane@example.com', linkedMemberId: null };
}

describe('contacts list', () => {
  it('sends the four filters and returns the directory page', async () => {
    const harness = createHarness();
    const result = await harness.run(['contacts', 'list', '--dev', '--json']);

    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((call) => call.method === 'listContacts')?.args).toEqual([
      SESSION_ID,
      { search: undefined, stage: undefined, status: undefined, tags: undefined, cursor: null },
    ]);
    expect(envelope(result.stdout)).toMatchObject({
      ok: true,
      target: 'dev',
      command: 'contacts.list',
      data: { items: [], nextCursor: null, truncated: false },
    });
    expect(result.stderr).toEqual([]);
  });

  it('maps --search, --stage, --status and --cursor to the backend input', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'contacts',
      'list',
      '--search',
      'M00002',
      '--stage',
      'commander',
      '--status',
      'archived',
      '--cursor',
      'tok',
      '--dev',
      '--json',
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((call) => call.method === 'listContacts')?.args).toEqual([
      SESSION_ID,
      { search: 'M00002', stage: 'commander', status: 'archived', tags: undefined, cursor: 'tok' },
    ]);
  });

  it('passes one tag, repeated tags and a comma-joined tag to the backend', async () => {
    const single = createHarness();
    const singleResult = await single.run([
      'contacts',
      'list',
      '--tag',
      'jcep_batch:2027',
      '--dev',
      '--json',
    ]);
    expect(singleResult.exitCode).toBe(0);
    expect(
      singleResult.backendCalls.find((call) => call.method === 'listContacts')?.args[1]
    ).toMatchObject({
      tags: ['jcep_batch:2027'],
    });

    for (const flag of [
      ['--tag', 'jcep_batch:2027', '--tag', 'jcep_batch:2028'],
      ['--tag', 'jcep_batch:2027,jcep_batch:2028'],
    ]) {
      const harness = createHarness();
      const result = await harness.run(['contacts', 'list', ...flag, '--dev', '--json']);
      expect(result.exitCode).toBe(0);
      expect(
        result.backendCalls.find((call) => call.method === 'listContacts')?.args[1]
      ).toMatchObject({
        tags: ['jcep_batch:2027', 'jcep_batch:2028'],
      });
    }
  });

  it('refuses a blank tag before any backend call', async () => {
    const harness = createHarness();
    const result = await harness.run(['contacts', 'list', '--tag', ' , ', '--dev', '--json']);
    expect(result.exitCode).toBe(2);
    expect(envelope(result.stdout).error?.code).toBe('USAGE_INVALID_ARGUMENT');
    expect(harness.backend.calls).toEqual([]);
  });

  it('refuses a bad stage or status before any backend call', async () => {
    const harness = createHarness();
    const badStage = await harness.run(['contacts', 'list', '--stage', 'boss', '--dev', '--json']);
    const badStatus = await harness.run([
      'contacts',
      'list',
      '--status',
      'gone',
      '--dev',
      '--json',
    ]);

    expect(badStage.exitCode).toBe(2);
    expect(badStatus.exitCode).toBe(2);
    expect(envelope(badStage.stdout).error?.code).toBe('USAGE_INVALID_ARGUMENT');
    expect(envelope(badStatus.stdout).error?.code).toBe('USAGE_INVALID_ARGUMENT');
    expect(harness.backend.calls).toEqual([]);
  });

  it('prints a masked phone and no email in human mode', async () => {
    const harness = createHarness({
      backend: {
        listContacts: async () => ({ items: [contactRow()], nextCursor: null, truncated: false }),
      },
    });
    const result = await harness.run(['contacts', 'list', '--dev']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout.join('\n')).toMatch(/MEMBER\s+NAME\s+STAGE\s+STATUS\s+PHONE/);
    const joined = result.stdout.join('\n');
    expect(joined).toContain('••••1234');
    expect(joined).not.toContain('+65 9123 4567');
    expect(joined).not.toContain('jane@example.com');
  });

  it('prints the empty copy for an empty page', async () => {
    const harness = createHarness();
    const result = await harness.run(['contacts', 'list', '--dev']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual(['No contacts match on dev.']);
  });

  it('maps a forbidden read to exit 4 with the directory permission', async () => {
    const harness = createHarness({ failures: { listContacts: 'forbidden' } });
    const result = await harness.run(['contacts', 'list', '--dev', '--json']);

    expect(result.exitCode).toBe(4);
    expect(envelope(result.stdout).error?.code).toBe('FORBIDDEN');
    expect(envelope(result.stdout).error?.details?.permission).toBe('directory:manage');
  });
});

describe('contacts show', () => {
  it('passes the member ID and prints the full detail in JSON', async () => {
    const harness = createHarness({ backend: { getContact: async () => contactDetail() } });
    const result = await harness.run(['contacts', 'show', MEMBER_ID, '--dev', '--json']);

    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((call) => call.method === 'getContact')?.args).toEqual([
      SESSION_ID,
      MEMBER_ID,
    ]);
    expect(envelope(result.stdout).data).toEqual(contactDetail());
  });

  it('prints the active tags and the legacy candidate ID in human mode', async () => {
    const harness = createHarness({ backend: { getContact: async () => contactDetail() } });
    const result = await harness.run(['contacts', 'show', MEMBER_ID, '--dev']);

    expect(result.exitCode).toBe(0);
    const joined = result.stdout.join('\n');
    expect(joined).toContain('Tags ');
    expect(joined).toContain('jcep_batch:2027');
    expect(joined).not.toContain('jcep_batch:2026');
    expect(joined).toContain('Legacy candidate ID');
    expect(joined).toContain('cand-032');
  });

  it('maps a missing contact to NOT_FOUND and a malformed ID to a usage error', async () => {
    const missing = createHarness({ backend: { getContact: async () => null } });
    const missingResult = await missing.run(['contacts', 'show', 'M99999', '--dev', '--json']);
    expect(missingResult.exitCode).toBe(6);
    expect(envelope(missingResult.stdout).error?.code).toBe('NOT_FOUND');
    expect(envelope(missingResult.stdout).error?.message).toContain('No contact M99999 on dev.');

    const malformed = createHarness();
    const badResult = await malformed.run(['contacts', 'show', 'X1', '--dev', '--json']);
    expect(badResult.exitCode).toBe(2);
    expect(envelope(badResult.stdout).error?.code).toBe('USAGE_INVALID_ARGUMENT');
    expect(badResult.backendCalls).toEqual([]);
  });
});

describe('contacts writes', () => {
  it('creates a contact with every field and the commander flag', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'contacts',
      'create',
      '--name',
      'Jane Tan',
      '--phone',
      '+65 9123 4567',
      '--email',
      'jane@example.com',
      '--birth-year',
      '2008',
      '--commander',
      '--dev',
      '--yes',
      '--json',
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((call) => call.method === 'createContact')?.args).toEqual([
      SESSION_ID,
      {
        displayName: 'Jane Tan',
        phone: '+65 9123 4567',
        email: 'jane@example.com',
        birthYear: 2008,
        asCommander: true,
      },
    ]);
    expect(envelope(result.stdout).data).toMatchObject({
      contactId: FAKE_CONTACT_ID,
      memberId: FAKE_CONTACT_MEMBER_ID,
      possibleDuplicates: [],
    });
  });

  it('refuses a create with no name before any write', async () => {
    const harness = createHarness();
    const result = await harness.run(['contacts', 'create', '--dev', '--yes', '--json']);

    expect(result.exitCode).toBe(2);
    expect(envelope(result.stdout).error?.code).toBe('USAGE_INVALID_ARGUMENT');
    expect(harness.backend.calls).toEqual([]);
  });

  it('prints one warning line per duplicate in human mode and keeps them in JSON', async () => {
    const duplicates = [{ memberId: 'M00001', reasons: ['phone'] }];
    const human = createHarness({
      backend: {
        createContact: async () => ({ ...FAKE_CREATE_RESULT, possibleDuplicates: duplicates }),
      },
    });
    const humanResult = await human.run(['contacts', 'create', '--name', 'Jane', '--dev', '--yes']);
    expect(humanResult.exitCode).toBe(0);
    expect(humanResult.stderr).toContain('Warning: possible duplicate M00001 (phone).');

    const json = createHarness({
      backend: {
        createContact: async () => ({ ...FAKE_CREATE_RESULT, possibleDuplicates: duplicates }),
      },
    });
    const jsonResult = await json.run([
      'contacts',
      'create',
      '--name',
      'Jane',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(envelope(jsonResult.stdout).data).toMatchObject({ possibleDuplicates: duplicates });
    expect(jsonResult.stderr).toEqual([]);
  });

  it('clears a phone with --phone= and refuses an update with no field', async () => {
    const harness = createHarness();
    const cleared = await harness.run([
      'contacts',
      'update',
      MEMBER_ID,
      '--phone=',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(cleared.exitCode).toBe(0);
    expect(harness.backend.calls.find((call) => call.method === 'updateContact')?.args).toEqual([
      SESSION_ID,
      MEMBER_ID,
      { phone: null },
    ]);

    const empty = await harness.run(['contacts', 'update', MEMBER_ID, '--dev', '--yes', '--json']);
    expect(empty.exitCode).toBe(2);
    expect(envelope(empty.stdout).error?.code).toBe('USAGE_INVALID_ARGUMENT');
    expect(harness.backend.calls.filter((call) => call.method === 'updateContact')).toHaveLength(1);
  });

  it('archives and unarchives with the member ID', async () => {
    const harness = createHarness();
    const archived = await harness.run([
      'contacts',
      'archive',
      MEMBER_ID,
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(archived.exitCode).toBe(0);
    expect(envelope(archived.stdout).data).toEqual({
      memberId: MEMBER_ID,
      contactId: FAKE_CONTACT_ID,
      status: 'archived',
    });
    expect(harness.backend.calls.find((call) => call.method === 'archiveContact')?.args).toEqual([
      SESSION_ID,
      MEMBER_ID,
    ]);

    const unarchived = await harness.run([
      'contacts',
      'unarchive',
      MEMBER_ID,
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(unarchived.exitCode).toBe(0);
    expect(envelope(unarchived.stdout).data).toEqual({
      memberId: MEMBER_ID,
      contactId: FAKE_CONTACT_ID,
      status: 'active',
    });
    expect(harness.backend.calls.find((call) => call.method === 'unarchiveContact')?.args).toEqual([
      SESSION_ID,
      MEMBER_ID,
    ]);
  });

  it('resolves exactly one account for link-account', async () => {
    const harness = createHarness({
      backend: { findAccountsByEmail: async () => [account('users_1')] },
    });
    const result = await harness.run([
      'contacts',
      'link-account',
      MEMBER_ID,
      '--email',
      'jane@example.com',
      '--dev',
      '--yes',
      '--json',
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((call) => call.method === 'linkContactAccount')?.args).toEqual([
      SESSION_ID,
      MEMBER_ID,
      'users_1',
    ]);
  });

  it('refuses link-account with no account, two accounts, or a bad email', async () => {
    const none = createHarness();
    const noneResult = await none.run([
      'contacts',
      'link-account',
      MEMBER_ID,
      '--email',
      'jane@example.com',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(noneResult.exitCode).toBe(6);
    expect(envelope(noneResult.stdout).error?.code).toBe('NOT_FOUND');
    expect(none.backend.calls.some((call) => call.method === 'linkContactAccount')).toBe(false);

    const two = createHarness({
      backend: { findAccountsByEmail: async () => [account('users_1'), account('users_2')] },
    });
    const twoResult = await two.run([
      'contacts',
      'link-account',
      MEMBER_ID,
      '--email',
      'jane@example.com',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(twoResult.exitCode).toBe(7);
    expect(envelope(twoResult.stdout).error?.code).toBe('CONFLICT');
    expect(two.backend.calls.some((call) => call.method === 'linkContactAccount')).toBe(false);

    const bad = createHarness();
    const badResult = await bad.run([
      'contacts',
      'link-account',
      MEMBER_ID,
      '--email',
      'not-an-email',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(badResult.exitCode).toBe(2);
    expect(envelope(badResult.stdout).error?.code).toBe('USAGE_INVALID_ARGUMENT');
    expect(bad.backend.calls).toEqual([]);
  });

  it('unlinks the account with the member ID', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'contacts',
      'unlink-account',
      MEMBER_ID,
      '--dev',
      '--yes',
      '--json',
    ]);

    expect(result.exitCode).toBe(0);
    expect(
      harness.backend.calls.find((call) => call.method === 'unlinkContactAccount')?.args
    ).toEqual([SESSION_ID, MEMBER_ID]);
    expect(envelope(result.stdout).data).toEqual({
      memberId: MEMBER_ID,
      contactId: FAKE_CONTACT_ID,
    });
  });

  it('creates a contact and then lists the directory through the fake backend', async () => {
    const rows: ContactRow[] = [];
    const harness = createHarness({
      backend: {
        createContact: async (_sessionId, input) => {
          rows.push({
            contactId: FAKE_CONTACT_ID,
            memberId: FAKE_CONTACT_MEMBER_ID,
            displayName: input.displayName,
            stage: 'contact_only',
            status: 'active',
            phoneLast4: null,
            hasAccount: false,
            tags: [],
          });
          return FAKE_CREATE_RESULT;
        },
        listContacts: async () => ({ items: rows, nextCursor: null, truncated: false }),
      },
    });
    const created = await harness.run([
      'contacts',
      'create',
      '--name',
      'CLI sequence check',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(created.exitCode).toBe(0);

    const listed = await harness.run(['contacts', 'list', '--dev', '--json']);
    expect(listed.exitCode).toBe(0);
    expect(envelope(listed.stdout).data).toMatchObject({
      items: [{ memberId: FAKE_CONTACT_MEMBER_ID, displayName: 'CLI sequence check' }],
    });
    expect([...created.backendCalls, ...listed.backendCalls].map((call) => call.method)).toEqual([
      'getState',
      'createContact',
      'getState',
      'listContacts',
    ]);
  });
});

describe('contacts help', () => {
  it('lists every command and the directory permission', async () => {
    const harness = createHarness();
    const result = await harness.run(['contacts', '--help']);
    const text = result.stdout.join('\n');

    for (const command of [
      'list',
      'show <memberId>',
      'create',
      'update <memberId>',
      'archive <memberId>',
      'unarchive <memberId>',
      'link-account <memberId>',
      'unlink-account <memberId>',
    ]) {
      expect(text).toContain(command);
    }
    expect(text).toContain('directory:manage');
  });
});

const FAKE_CREATE_RESULT = {
  contactId: FAKE_CONTACT_ID,
  memberId: FAKE_CONTACT_MEMBER_ID,
  possibleDuplicates: [],
};
