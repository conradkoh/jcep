import { chmod, mkdir, mkdtemp, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createFileCredentialStore, defaultCredentialsDir } from './fileCredentialStore';
import { CredentialStoreError } from '../ports/CredentialStore';
import type { StoredCredential } from '../ports/CredentialStore';

const CREDENTIAL: StoredCredential = {
  sessionId: 'sess-1',
  deploymentUrl: 'https://unit-test-123.convex.cloud',
  savedAt: 1_700_000_000_000,
};

async function makeStore(): Promise<{
  dir: string;
  file: string;
  store: ReturnType<typeof createFileCredentialStore>;
}> {
  const tmp = await mkdtemp(join(tmpdir(), 'jcep-credentials-'));
  const dir = join(tmp, 'jcep', 'credentials');
  return { dir, file: join(dir, 'prod.json'), store: createFileCredentialStore({ dir }) };
}

async function expectReason(promise: Promise<unknown>, reason: string): Promise<void> {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(CredentialStoreError);
  expect((error as CredentialStoreError).reason).toBe(reason);
}

describe('createFileCredentialStore: round trip and modes', () => {
  it('writes and reads a credential with 0600 inside a 0700 directory', async () => {
    const { dir, file, store } = await makeStore();
    await store.write('prod', CREDENTIAL);
    expect(await store.read('prod')).toEqual(CREDENTIAL);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
  });

  it('returns null when the file does not exist', async () => {
    const { store } = await makeStore();
    expect(await store.read('prod')).toBeNull();
  });
});

describe('createFileCredentialStore: corruption and insecurity', () => {
  it('rejects a file that is not JSON', async () => {
    const { dir, file, store } = await makeStore();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(file, 'not json', { mode: 0o600 });
    await expectReason(store.read('prod'), 'corrupt');
  });

  it('rejects an unknown format version', async () => {
    const { dir, file, store } = await makeStore();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(file, JSON.stringify({ version: 2, target: 'prod', ...CREDENTIAL }), {
      mode: 0o600,
    });
    await expectReason(store.read('prod'), 'corrupt');
  });

  it('rejects a record bound to another target', async () => {
    const { dir, file, store } = await makeStore();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(file, JSON.stringify({ version: 1, target: 'dev', ...CREDENTIAL }), {
      mode: 0o600,
    });
    await expectReason(store.read('prod'), 'corrupt');
  });

  it('rejects a file with group or other permissions', async () => {
    const { dir, file, store } = await makeStore();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(file, JSON.stringify({ version: 1, target: 'prod', ...CREDENTIAL }), {
      mode: 0o600,
    });
    await chmod(file, 0o644);
    await expectReason(store.read('prod'), 'insecure');
  });

  it('rejects a symlink at the credential path', async () => {
    const { dir, file, store } = await makeStore();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const real = join(dir, 'real.json');
    await writeFile(real, JSON.stringify({ version: 1, target: 'prod', ...CREDENTIAL }), {
      mode: 0o600,
    });
    await symlink(real, file);
    await expectReason(store.read('prod'), 'insecure');
  });
});

describe('createFileCredentialStore: removal', () => {
  it('removes the file, and removing a missing file is not an error', async () => {
    const { file, store } = await makeStore();
    await store.write('prod', CREDENTIAL);
    await store.remove('prod');
    expect(await store.read('prod')).toBeNull();
    await expect(store.remove('prod')).resolves.toBeUndefined();
    expect(file).toBeDefined();
  });

  it('keeps the file when onlyIfSessionId does not match and removes it when it does', async () => {
    const { store } = await makeStore();
    await store.write('prod', CREDENTIAL);
    await store.remove('prod', { onlyIfSessionId: 'other' });
    expect(await store.read('prod')).toEqual(CREDENTIAL);
    await store.remove('prod', { onlyIfSessionId: 'sess-1' });
    expect(await store.read('prod')).toBeNull();
  });
});

describe('defaultCredentialsDir', () => {
  it('uses ~/.config by default', () => {
    expect(defaultCredentialsDir({}, '/home/x')).toBe('/home/x/.config/jcep/credentials');
  });

  it('uses an absolute XDG_CONFIG_HOME', () => {
    expect(defaultCredentialsDir({ XDG_CONFIG_HOME: '/custom' }, '/home/x')).toBe(
      '/custom/jcep/credentials'
    );
  });

  it('ignores a relative XDG_CONFIG_HOME', () => {
    expect(defaultCredentialsDir({ XDG_CONFIG_HOME: 'rel' }, '/home/x')).toBe(
      '/home/x/.config/jcep/credentials'
    );
  });
});
