import type { SignupMethod } from './signupMethods';

export const featureFlags = {
  disableLogin: false,
  /** null or [] = signups disabled. Default ['self'] preserves current open self-signup. */
  allowedSignupMethods: ['self'] as SignupMethod[] | null,
  /**
   * JCEP reference-data write gate (design: default off). Only the deployment environment
   * variable `JCEP_REFERENCE_WRITES_ENABLED=true` opens it; see `convex/utils/referenceWrites.ts`.
   */
  referenceDataWritesDefault: false,
};
