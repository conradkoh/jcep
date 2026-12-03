import { featureFlags } from './featureFlags';

export const SignupMethod = {
  Self: 'self',
  Invite: 'invite',
} as const;

export type SignupMethod = (typeof SignupMethod)[keyof typeof SignupMethod];

export const SIGNUP_METHODS = [SignupMethod.Self, SignupMethod.Invite] as const;

/** Legacy compiled policy. Runtime auth reads this until the P8 cutover removes it. */
export function getAllowedSignupMethods(): SignupMethod[] {
  const raw = featureFlags.allowedSignupMethods;
  if (!raw?.length) return [];
  return raw.filter((m): m is SignupMethod => (SIGNUP_METHODS as readonly string[]).includes(m));
}

export function isSignupMethod(value: string): value is SignupMethod {
  return (SIGNUP_METHODS as readonly string[]).includes(value);
}

/** Deduplicated and in the canonical `self` then `invite` order. */
export function normalizeSignupMethods(methods: readonly SignupMethod[]): SignupMethod[] {
  const unique = new Set<SignupMethod>(methods);
  return SIGNUP_METHODS.filter((method) => unique.has(method));
}

/** Order-insensitive set equality over the two supported signup tokens. */
export function sameSignupMethods(left: readonly string[], right: readonly string[]): boolean {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  return leftSet.size === rightSet.size && [...leftSet].every((method) => rightSet.has(method));
}

export function isSignupAllowed(
  methods: readonly SignupMethod[] = getAllowedSignupMethods()
): boolean {
  return methods.length > 0;
}

export function isSelfSignupAllowed(
  methods: readonly SignupMethod[] = getAllowedSignupMethods()
): boolean {
  return methods.includes(SignupMethod.Self);
}

export function isInviteSignupAllowed(
  methods: readonly SignupMethod[] = getAllowedSignupMethods()
): boolean {
  return methods.includes(SignupMethod.Invite);
}

export function getSignupConfigLabel(
  methods: readonly SignupMethod[] = getAllowedSignupMethods()
): string {
  if (methods.length === 0) return 'Disabled';
  if (methods.length === 2) return 'Self + Invite';
  if (methods[0] === SignupMethod.Invite) return 'Invite only';
  return 'Open (self)';
}
