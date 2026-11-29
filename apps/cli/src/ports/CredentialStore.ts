import type { Target } from '../core/types';

export interface StoredCredential {
  sessionId: string;
  deploymentUrl: string;
  savedAt: number;
}

/**
 * The only error a credential store rejects with. The message is the reason, so a path or file
 * content can never reach the terminal.
 */
export class CredentialStoreError extends Error {
  constructor(
    readonly reason: 'corrupt' | 'insecure' | 'io',
    options?: { cause?: unknown }
  ) {
    super(reason, options);
  }
}

/** One credential per target. A credential never crosses between targets (see I2). */
export interface CredentialStore {
  /** `null` when there is no file; rejects with a corrupt/insecure/io failure otherwise. */
  read(target: Target): Promise<StoredCredential | null>;
  write(target: Target, credential: StoredCredential): Promise<void>;
  /** A missing file is not an error. With `onlyIfSessionId`, delete only when the stored id matches. */
  remove(target: Target, options?: { onlyIfSessionId?: string }): Promise<void>;
}
