import { e2eContactName } from '@workspace/backend/application/e2e';
import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import type { ConvexHttpClient } from 'convex/browser';
import type { SessionId } from 'convex-helpers/server/sessions';

export interface E2eContact {
  contactId: Id<'contacts'>;
  memberId: string;
  displayName: string;
}

/**
 * Create a contact the e2e purge owns.
 *
 * Every spec must create its contacts through this helper. The `E2E ` name prefix is the
 * purge's identification rule, so a direct `api.directory.contacts.createContact` call with
 * another name leaves residue that no later run removes.
 */
export async function createE2eContact(
  client: ConvexHttpClient,
  sessionId: SessionId,
  label: string,
  options: { asCommander?: boolean } = {}
): Promise<E2eContact> {
  const displayName = e2eContactName(label);
  const created = await client.mutation(api.directory.contacts.createContact, {
    sessionId,
    displayName,
    asCommander: options.asCommander,
  });
  return { ...created, displayName };
}
