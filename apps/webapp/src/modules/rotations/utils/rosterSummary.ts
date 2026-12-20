import type { RosterSummaryInput } from '../types';

/** Every participant on the rotation: application placements and directory placements. */
export function countRotationParticipants(roster: RosterSummaryInput): number {
  const placedApplicants = roster.applicants.filter((applicant) => applicant.placement !== null);
  return placedApplicants.length + roster.contactOnlyParticipants.length;
}

/** A rotation with any participant or review form stays. Remove both before a delete. */
export function canDeleteRotation(roster: RosterSummaryInput): boolean {
  return countRotationParticipants(roster) === 0 && roster.reviewFormCount === 0;
}
