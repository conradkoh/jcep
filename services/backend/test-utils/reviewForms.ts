import type { Id } from '../convex/_generated/dataModel';
import { t } from '../test.setup';

export type LegacyReviewFormSeed = {
  createdBy: Id<'users'>;
  rotationYear: number;
  rotationNumber: number;
  buddyName?: string;
  juniorCommanderName?: string;
  buddyUserId?: Id<'users'> | null;
  juniorCommanderUserId?: Id<'users'> | null;
  buddyContactId?: Id<'contacts'>;
  juniorCommanderContactId?: Id<'contacts'>;
  ageGroup?: 'RK' | 'DR' | 'AR' | 'ER';
  evaluationDate?: number;
  rotationId?: Id<'rotations'>;
  rotationParticipantId?: Id<'rotationParticipants'>;
  status?: 'not_started' | 'in_progress' | 'complete' | 'submitted';
  archivedAt?: number | null;
};

/**
 * Insert a review form row as the pre-directory code wrote it: typed names, no required links.
 * Creation through `createReviewForm` cannot produce these rows any more. Fixture use only.
 */
export async function insertLegacyReviewForm(
  seed: LegacyReviewFormSeed
): Promise<Id<'reviewForms'>> {
  return await t.run((ctx) =>
    ctx.db.insert('reviewForms', {
      schemaVersion: 1,
      buddyAccessToken: `buddy-${Math.random()}`,
      jcAccessToken: `jc-${Math.random()}`,
      tokenExpiresAt: null,
      buddyResponsesVisibleToJC: false,
      jcResponsesVisibleToBuddy: false,
      visibilityChangedAt: null,
      visibilityChangedBy: null,
      rotationYear: seed.rotationYear,
      rotationNumber: seed.rotationNumber,
      buddyUserId: seed.buddyUserId ?? null,
      buddyName: seed.buddyName ?? 'Buddy Name',
      juniorCommanderUserId: seed.juniorCommanderUserId ?? null,
      juniorCommanderName: seed.juniorCommanderName ?? 'JC Name',
      ...(seed.juniorCommanderContactId === undefined
        ? {}
        : { juniorCommanderContactId: seed.juniorCommanderContactId }),
      ...(seed.buddyContactId === undefined ? {} : { buddyContactId: seed.buddyContactId }),
      ...(seed.rotationId === undefined ? {} : { rotationId: seed.rotationId }),
      ...(seed.rotationParticipantId === undefined
        ? {}
        : { rotationParticipantId: seed.rotationParticipantId }),
      ageGroup: seed.ageGroup ?? 'RK',
      evaluationDate: seed.evaluationDate ?? 0,
      nextRotationPreference: null,
      buddyEvaluation: null,
      jcReflection: null,
      jcFeedback: null,
      status: seed.status ?? 'not_started',
      submittedAt: null,
      submittedBy: null,
      createdBy: seed.createdBy,
      archivedAt: seed.archivedAt ?? null,
    })
  );
}
