import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';

import type { Target } from '../core/types';
import { CredentialStoreError } from '../ports/CredentialStore';
import type { CredentialStore, StoredCredential } from '../ports/CredentialStore';

const FILE_MODE = 0o600;
const DIR_MODE = 0o700;
const FORMAT_VERSION = 1;

interface StoredFile {
  version: number;
  target: Target;
  deploymentUrl: string;
  sessionId: string;
  savedAt: number;
}

/**
 * Resolves the credential directory: `$XDG_CONFIG_HOME/jcep/credentials` when that variable is an
 * absolute path, otherwise `~/.config/jcep/credentials`. A relative XDG value is ignored so the
 * location never depends on the current directory.
 */
export function defaultCredentialsDir(env: NodeJS.ProcessEnv, home: string): string {
  const xdg = env.XDG_CONFIG_HOME;
  const base = typeof xdg === 'string' && isAbsolute(xdg) ? xdg : join(home, '.config');
  return join(base, 'jcep', 'credentials');
}

/**
 * One file per target, mode 0600 in a 0700 directory, written atomically. Each record is bound to
 * its target and to the deployment URL it was created against; reads reject symlinks, foreign-owned
 * files and any group/other permission bit.
 */
export function createFileCredentialStore(options: { dir: string }): CredentialStore {
  const dir = options.dir;
  const fileFor = (target: Target) => join(dir, `${target}.json`);

  return {
    read: (target) => readCredential(fileFor(target), target),
    write: (target, credential) => writeCredential(dir, fileFor(target), target, credential),
    // fallow-ignore-next-line complexity
    remove: async (target, removeOptions) => {
      const file = fileFor(target);
      const onlyIfSessionId = removeOptions?.onlyIfSessionId;
      if (onlyIfSessionId !== undefined) {
        let stored: StoredCredential | null = null;
        try {
          stored = await readCredential(file, target);
        } catch {
          // A corrupt or insecure file can never match a live session; fall through and remove it.
          stored = null;
        }
        if (stored !== null && stored.sessionId !== onlyIfSessionId) return;
      }
      await unlinkIgnoringMissing(file);
    },
  };
}

// fallow-ignore-next-line complexity
async function readCredential(file: string, target: Target): Promise<StoredCredential | null> {
  let stats;
  try {
    stats = await lstat(file);
  } catch (error) {
    if (isMissing(error)) return null;
    throw new CredentialStoreError('io', { cause: error });
  }
  if (stats.isSymbolicLink()) throw new CredentialStoreError('insecure');
  if (!stats.isFile()) throw new CredentialStoreError('corrupt');
  if (typeof process.getuid === 'function' && stats.uid !== process.getuid()) {
    throw new CredentialStoreError('insecure');
  }
  if ((stats.mode & 0o077) !== 0) throw new CredentialStoreError('insecure');

  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    throw new CredentialStoreError('io', { cause: error });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CredentialStoreError('corrupt');
  }
  if (!isStoredFile(parsed, target)) throw new CredentialStoreError('corrupt');
  return {
    sessionId: parsed.sessionId,
    deploymentUrl: parsed.deploymentUrl,
    savedAt: parsed.savedAt,
  };
}

// fallow-ignore-next-line complexity
function isStoredFile(value: unknown, target: Target): value is StoredFile {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.version === FORMAT_VERSION &&
    record.target === target &&
    isNonEmptyString(record.deploymentUrl) &&
    isNonEmptyString(record.sessionId) &&
    typeof record.savedAt === 'number' &&
    Number.isFinite(record.savedAt)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

async function writeCredential(
  dir: string,
  file: string,
  target: Target,
  credential: StoredCredential
): Promise<void> {
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  const payload: StoredFile = {
    version: FORMAT_VERSION,
    target,
    deploymentUrl: credential.deploymentUrl,
    sessionId: credential.sessionId,
    savedAt: credential.savedAt,
  };
  try {
    await mkdir(dir, { recursive: true, mode: DIR_MODE });
    await chmod(dir, DIR_MODE);
    await chmod(dirname(dir), DIR_MODE);
    await writeFile(temp, `${JSON.stringify(payload)}\n`, { flag: 'wx', mode: FILE_MODE });
    await rename(temp, file);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw new CredentialStoreError('io', { cause: error });
  }
}

async function unlinkIgnoringMissing(file: string): Promise<void> {
  try {
    await unlink(file);
  } catch (error) {
    if (isMissing(error)) return;
    throw new CredentialStoreError('io', { cause: error });
  }
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
  );
}
