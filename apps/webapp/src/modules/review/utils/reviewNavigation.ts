import type { Id } from '@workspace/backend/convex/_generated/dataModel';

export const REVIEW_LIST_PATH = '/app/review';
export const REVIEW_MANAGEMENT_PATH = '/app/review-management';

/** The only `returnTo` value that Review Management links send. */
const REVIEW_MANAGEMENT_RETURN_KEY = 'review-management';

/**
 * Query keys that Review Management state uses.
 * Only these keys cross from a source URL to a destination URL.
 */
const REVIEW_MANAGEMENT_STATE_KEYS = [
  'tab',
  'formStatus',
  'year',
  'rotation',
  'rotationId',
] as const;

type SearchParams = Pick<URLSearchParams, 'get'>;

export type ReviewManagementTab = 'generate' | 'browse';
export type ReviewManagementFormStatus = 'active' | 'archived';
/** Builds the detail link for one review form. */
export type ReviewFormHref = (formId: Id<'reviewForms'>) => string;

/**
 * Reads the Review Management tab state from a URL.
 * Missing or unknown values fall back to Generate Forms and Active.
 */
export function readReviewManagementTabs(params: SearchParams): {
  tab: ReviewManagementTab;
  formStatus: ReviewManagementFormStatus;
} {
  return {
    tab: params.get('tab') === 'browse' ? 'browse' : 'generate',
    formStatus: params.get('formStatus') === 'archived' ? 'archived' : 'active',
  };
}

/** Copies the permitted state keys. Keys that are absent stay absent. */
function copyReviewManagementParams(source?: SearchParams): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of REVIEW_MANAGEMENT_STATE_KEYS) {
    const value = source?.get(key);
    if (value != null) params.set(key, value);
  }
  return params;
}

/**
 * Resolves the destination for a form Back link.
 * Accepts only the Review Management key. Every other key returns Review Forms.
 *
 * @param key - The `returnTo` query value from the form URL
 * @param source - The form URL search parameters that carry Review Management state
 */
export function resolveReviewReturnTo(key: string | null, source?: SearchParams): string {
  if (key !== REVIEW_MANAGEMENT_RETURN_KEY) return REVIEW_LIST_PATH;
  const query = copyReviewManagementParams(source).toString();
  return query ? `${REVIEW_MANAGEMENT_PATH}?${query}` : REVIEW_MANAGEMENT_PATH;
}

/**
 * Builds a form detail link from Review Management.
 * The link carries the Review Management tab state so Back restores it.
 *
 * @param formId - The review form to open
 * @param source - The current Review Management search parameters
 */
export function buildReviewManagementFormHref(
  formId: Id<'reviewForms'>,
  source: SearchParams
): string {
  // Canonical tabs come first so every link has one fixed key order.
  const { tab, formStatus } = readReviewManagementTabs(source);
  const params = new URLSearchParams({ tab, formStatus });
  copyReviewManagementParams(source).forEach((value, key) => {
    if (!params.has(key)) params.set(key, value);
  });
  params.set('returnTo', REVIEW_MANAGEMENT_RETURN_KEY);
  return `${REVIEW_LIST_PATH}/${formId}?${params.toString()}`;
}
