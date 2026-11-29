import type { Target } from '../../src/core/types';
import type { CredentialStore, StoredCredential } from '../../src/ports/CredentialStore';

export interface CredentialCall {
  method: 'read' | 'write' | 'remove';
  target: Target;
  onlyIfSessionId?: string;
}

export interface FakeCredentialStore extends CredentialStore {
  readonly calls: CredentialCall[];
  readonly files: Map<Target, StoredCredential>;
}

export function createFakeCredentialStore(): FakeCredentialStore {
  const calls: CredentialCall[] = [];
  const files = new Map<Target, StoredCredential>();
  return {
    calls,
    files,
    read: async (target) => {
      calls.push({ method: 'read', target });
      return files.get(target) ?? null;
    },
    write: async (target, credential) => {
      calls.push({ method: 'write', target });
      files.set(target, credential);
    },
    remove: async (target, options) => {
      calls.push({ method: 'remove', target, onlyIfSessionId: options?.onlyIfSessionId });
      files.delete(target);
    },
  };
}
