import type { Target } from '../../src/core/types';
import type {
  CredentialStoreError,
  CredentialStore,
  StoredCredential,
} from '../../src/ports/CredentialStore';

export interface CredentialCall {
  method: 'read' | 'write' | 'remove';
  target: Target;
  onlyIfSessionId?: string;
}

export interface FakeCredentialStore extends CredentialStore {
  readonly calls: CredentialCall[];
  readonly files: Map<Target, StoredCredential>;
  /** When set, the matching operation rejects with this error. */
  failRead: CredentialStoreError | null;
  failWrite: CredentialStoreError | null;
  failRemove: CredentialStoreError | null;
}

export interface FakeCredentialStoreOptions {
  files?: Iterable<readonly [Target, StoredCredential]>;
  failRead?: CredentialStoreError | null;
  failWrite?: CredentialStoreError | null;
  failRemove?: CredentialStoreError | null;
}

export function createFakeCredentialStore(
  options: FakeCredentialStoreOptions = {}
): FakeCredentialStore {
  const calls: CredentialCall[] = [];
  const files = new Map<Target, StoredCredential>(options.files);
  const store: FakeCredentialStore = {
    calls,
    files,
    failRead: options.failRead ?? null,
    failWrite: options.failWrite ?? null,
    failRemove: options.failRemove ?? null,
    read: async (target) => {
      calls.push({ method: 'read', target });
      if (store.failRead !== null) throw store.failRead;
      return files.get(target) ?? null;
    },
    write: async (target, credential) => {
      calls.push({ method: 'write', target });
      if (store.failWrite !== null) throw store.failWrite;
      files.set(target, credential);
    },
    remove: async (target, removeOptions) => {
      calls.push({ method: 'remove', target, onlyIfSessionId: removeOptions?.onlyIfSessionId });
      if (store.failRemove !== null) throw store.failRemove;
      const onlyIfSessionId = removeOptions?.onlyIfSessionId;
      if (onlyIfSessionId !== undefined && files.get(target)?.sessionId !== onlyIfSessionId) return;
      files.delete(target);
    },
  };
  return store;
}
