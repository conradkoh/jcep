import { api } from '@workspace/backend/convex/_generated/api';
import { ConvexHttpClient } from 'convex/browser';
import type { SessionId } from 'convex-helpers/server/sessions';

import { getConvexUrl } from './env';

export async function promoteSessionToSystemAdmin(sessionId: SessionId): Promise<void> {
  const client = new ConvexHttpClient(getConvexUrl());
  await client.mutation(api.e2e.promoteSessionToSystemAdmin, { sessionId });
}

/**
 * Ensures an `auth_providerConfigs` row of type `google` exists, so admin pages
 * render their configured-state controls (the Google Auth page offers
 * "Reset Configuration" only when a saved configuration exists).
 *
 * Never overwrites an existing configuration, so real dev credentials survive,
 * and stores `enabled: false` so `googleAuthAvailable` stays false and the
 * login page is unchanged.
 */
export async function ensureGoogleAuthConfig(sessionId: SessionId, origin: string): Promise<void> {
  const client = new ConvexHttpClient(getConvexUrl());
  const existing = await client.query(api.system.auth.google.getConfig, { sessionId });
  if (existing) return;

  await client.mutation(api.system.auth.google.updateConfig, {
    sessionId,
    enabled: false,
    clientId: 'e2e-google-client-id',
    clientSecret: 'e2e-google-client-secret',
    redirectUris: [`${origin}/api/auth/google/callback`],
  });
}
