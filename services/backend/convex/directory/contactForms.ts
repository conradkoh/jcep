/**
 * Shared review-form projection for the contact directory.
 *
 * A contact can appear on a review form as the Junior Commander (JC) or as the
 * buddy. This module loads both roles from the dedicated contact indexes so the
 * person record and the self record report the same rows in the same order.
 *
 * It exports no Convex functions and performs no permission checks: callers guard first.
 */
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

/** Upper bound per role, so a read stays bounded even for a very active contact. */
const FORMS_PER_ROLE = 100;

export interface ContactFormRow {
  formId: Id<'reviewForms'>;
  rotationYear: number;
  rotationNumber: number;
  status: Doc<'reviewForms'>['status'];
  role: 'jc' | 'buddy';
  archived: boolean;
  evaluationDate: number;
  nextRotationPreference: Doc<'reviewForms'>['nextRotationPreference'];
  juniorCommanderName: string;
  buddyName: string;
}

/**
 * Every form where the contact is the Junior Commander or the buddy.
 *
 * Reads `by_jc_contact` and `by_buddy_contact` and takes at most 100 rows per
 * role. Sorts newest first by `rotationYear` desc, then `rotationNumber` desc,
 * then `formId` for a stable order. A contact that is both JC and buddy on one
 * form gets two rows, one per role.
 */
export async function listContactReviewForms(
  ctx: QueryCtx,
  contactId: Id<'contacts'>
): Promise<ContactFormRow[]> {
  const jcRows = await ctx.db
    .query('reviewForms')
    .withIndex('by_jc_contact', (q) => q.eq('juniorCommanderContactId', contactId))
    .take(FORMS_PER_ROLE);
  const buddyRows = await ctx.db
    .query('reviewForms')
    .withIndex('by_buddy_contact', (q) => q.eq('buddyContactId', contactId))
    .take(FORMS_PER_ROLE);

  const rows: ContactFormRow[] = [
    ...jcRows.map((doc) => toContactFormRow(doc, 'jc')),
    ...buddyRows.map((doc) => toContactFormRow(doc, 'buddy')),
  ];
  return rows.sort(compareForms);
}

function toContactFormRow(doc: Doc<'reviewForms'>, role: 'jc' | 'buddy'): ContactFormRow {
  return {
    formId: doc._id,
    rotationYear: doc.rotationYear,
    rotationNumber: doc.rotationNumber,
    status: doc.status,
    role,
    archived: doc.archivedAt != null,
    evaluationDate: doc.evaluationDate,
    nextRotationPreference: doc.nextRotationPreference,
    juniorCommanderName: doc.juniorCommanderName,
    buddyName: doc.buddyName,
  };
}

function compareForms(a: ContactFormRow, b: ContactFormRow): number {
  if (a.rotationYear !== b.rotationYear) return b.rotationYear - a.rotationYear;
  if (a.rotationNumber !== b.rotationNumber) return b.rotationNumber - a.rotationNumber;
  return String(a.formId).localeCompare(String(b.formId));
}
