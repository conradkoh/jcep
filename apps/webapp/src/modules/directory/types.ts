/**
 * Directory view types.
 *
 * Every projection is re-exported from the backend module that produces it, so a backend
 * change breaks this build instead of drifting. Only the webapp's own view state lives here.
 */
import type {
  ContactRole,
  ContactStage,
  ContactStatus,
} from '@workspace/backend/application/directory/contract';
import type { ReviewStatus } from '@workspace/backend/application/review/contract';
import type { BackfillReport } from '@workspace/backend/convex/directory/backfill';

export type { ContactRole, ContactStage, ContactStatus, ReviewStatus };

export type {
  ContactFilters,
  ContactListRow,
  ContactPickerRow,
  ContactRecord,
  DirectoryPage,
  AuditEntryView,
} from '@workspace/backend/convex/directory/contacts';
export type { AccountLookupRow, SelfRecord } from '@workspace/backend/convex/directory/accounts';
export type { ContactMergeRow } from '@workspace/backend/convex/directory/contactMerges';
export type { DuplicateSuggestionView } from '@workspace/backend/convex/directory/merges';
export type {
  ContactSuggestion,
  ReviewFormQueueItem,
} from '@workspace/backend/convex/directory/reviewLinks';
export type { BackfillReport } from '@workspace/backend/convex/directory/backfill';

/** Display labels for the stage badge. Uppercase is protocol, not a heading style. */
export const CONTACT_STAGE_LABELS: Record<ContactStage, string> = {
  contact_only: 'CONTACT ONLY',
  applicant: 'APPLICANT',
  candidate: 'CANDIDATE',
  junior_commander: 'JUNIOR COMMANDER',
  commander: 'COMMANDER',
};

/** Title-case labels for the filter controls, which are not badges. */
export const CONTACT_STAGE_OPTION_LABELS: Record<ContactStage, string> = {
  contact_only: 'Contact only',
  applicant: 'Applicant',
  candidate: 'Candidate',
  junior_commander: 'Junior Commander',
  commander: 'Commander',
};

export const CONTACT_ROLE_OPTION_LABELS: Record<ContactRole, string> = {
  applicant: 'Applicant',
  candidate: 'Candidate',
  junior_commander: 'Junior Commander',
  commander: 'Commander',
};

/** The seven filter controls hold strings, because a `Select` value is a string or null. */
export interface DirectoryFilterValues {
  stage: string;
  status: string;
  role: string;
  applicationYear: string;
  rotationId: string;
  reviewStatus: string;
  hasAccount: string;
}

export const EMPTY_DIRECTORY_FILTERS: DirectoryFilterValues = {
  stage: '',
  status: '',
  role: '',
  applicationYear: '',
  rotationId: '',
  reviewStatus: '',
  hasAccount: '',
};

export interface ContactFormValues {
  displayName: string;
  phone: string;
  email: string;
  birthYear: string;
  asCommander: boolean;
}

/** Two picker modes ship now; `rotation` arrives with the rotation dialog in P8b. */
export type ContactPickerMode = 'directory' | 'commander';

/** The counters the backfill page shows, in display order. */
export const BACKFILL_STAT_FIELDS = [
  'contactsTotal',
  'memberIdHighWater',
  'pendingApplications',
  'pendingCandidates',
  'pendingParticipants',
  'formsMissingJcContact',
  'formsMissingBuddyContact',
  'openDuplicateSuggestions',
] as const satisfies readonly (keyof BackfillReport)[];
