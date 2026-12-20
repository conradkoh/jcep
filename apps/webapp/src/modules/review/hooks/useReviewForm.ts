/**
 * Main data access hook for JCEP Review Forms
 */

import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useSessionMutation, useSessionQuery } from 'convex-helpers/react/sessions';
import { useMemo } from 'react';

import type {
  AllReviewFormsReturn,
  ContactFieldRole,
  ContactFieldSave,
  ContactFieldSaveResult,
  CreateReviewFormParams,
  CreateReviewFormResponse,
  RegenerateTokensResponse,
  ReviewForm,
  ReviewFormHookReturn,
  ReviewFormsByYearReturn,
  SectionCompletion,
  UpdateBuddyEvaluationParams,
  UpdateJCFeedbackParams,
  UpdateJCReflectionParams,
  UpdateParticularsParams,
} from '../types';
import {
  isBuddyEvaluationComplete,
  isJCFeedbackComplete,
  isJCReflectionComplete,
} from '../utils/sectionCompletionHelpers';

import { REVIEWS_MANAGE_PERMISSION, authStateHasPermission } from '@/application/auth';

/**
 * Hook to get a single review form with computed state
 */
export function useReviewForm(formId: Id<'reviewForms'> | null | undefined): ReviewFormHookReturn {
  const form = useSessionQuery(api.reviewForms.getReviewForm, formId ? { formId } : 'skip') as
    ReviewForm | undefined | null;

  const authState = useSessionQuery(api.auth.getState, {});

  const sectionCompletion = useMemo<SectionCompletion>(() => {
    if (!form) {
      return {
        particulars: false,
        buddyEvaluation: false,
        jcReflection: false,
        jcFeedback: false,
      };
    }

    const buddyComplete = isBuddyEvaluationComplete(form);
    const jcReflectionComplete = isJCReflectionComplete(form);
    const jcFeedbackComplete = isJCFeedbackComplete(form);

    return {
      particulars: true, // Always true if form exists
      buddyEvaluation: buddyComplete,
      jcReflection: jcReflectionComplete,
      jcFeedback: jcFeedbackComplete,
    };
  }, [form]);

  const canEditBuddySection = useMemo(() => {
    if (!form || form.status === 'submitted') return false;
    return form.viewerAccess?.isAdmin === true || form.viewerAccess?.isBuddy === true;
  }, [form]);

  const canEditJCSection = useMemo(() => {
    if (!form || form.status === 'submitted') return false;
    return form.viewerAccess?.isAdmin === true || form.viewerAccess?.isJC === true;
  }, [form]);

  const isAdmin = useMemo(() => {
    return authStateHasPermission(authState, REVIEWS_MANAGE_PERMISSION);
  }, [authState]);

  return {
    form,
    isLoading: form === undefined,
    error: null,
    sectionCompletion,
    canEditBuddySection,
    canEditJCSection,
    isAdmin,
  };
}

/**
 * Hook to get review forms by year for the current user
 */
export function useReviewFormsByYear(
  year: number,
  rotationNumber?: number
): ReviewFormsByYearReturn {
  const forms = useSessionQuery(api.reviewForms.getReviewFormsByYear, {
    year,
    ...(rotationNumber !== undefined ? { rotationNumber } : {}),
  }) as ReviewForm[] | undefined;

  return {
    forms,
    isLoading: forms === undefined,
    error: null,
  };
}

/**
 * Hook to get all review forms by year (admin only)
 */
export function useAllReviewFormsByYear(
  year: number,
  rotationNumber?: number,
  status?: 'not_started' | 'in_progress' | 'complete' | 'submitted',
  ageGroup?: 'RK' | 'DR' | 'AR' | 'ER',
  includeArchived?: boolean
): AllReviewFormsReturn {
  const forms = useSessionQuery(api.reviewForms.getAllReviewFormsByYear, {
    year,
    rotationNumber,
    status,
    ageGroup,
    includeArchived,
  }) as ReviewForm[] | undefined;

  return {
    forms,
    isLoading: forms === undefined,
    error: null,
    totalCount: forms?.length || 0,
  };
}

/**
 * Hook to create a new review form
 * Returns form ID and access tokens
 */
export function useCreateReviewForm() {
  const createMutation = useSessionMutation(api.reviewForms.createReviewForm);

  return async (params: CreateReviewFormParams): Promise<CreateReviewFormResponse> => {
    return await createMutation(params);
  };
}

/**
 * Hook to get review forms for a rotation (admin only)
 */
export function useReviewFormsByRotation(rotationId: Id<'rotations'> | null) {
  const forms = useSessionQuery(
    api.reviewForms.getReviewFormsByRotation,
    rotationId ? { rotationId } : 'skip'
  ) as ReviewForm[] | undefined;

  return {
    forms,
    isLoading: forms === undefined,
    error: null,
  };
}

/**
 * Hook to update particulars section
 */
export function useUpdateParticulars() {
  const updateMutation = useSessionMutation(api.reviewForms.updateParticulars);

  return async (params: UpdateParticularsParams): Promise<void> => {
    await updateMutation(params);
  };
}

/**
 * Link an existing contact, or create and link a new one, for one contact field of a form.
 * One mutation owns both writes; the result carries the member ID and any duplicate hints.
 */
export function useUpdateParticularsContact() {
  const mutation = useSessionMutation(api.reviewForms.updateParticularsContact);

  return async (args: {
    formId: Id<'reviewForms'>;
    role: ContactFieldRole;
    expectedContactId: Id<'contacts'> | null;
    save: ContactFieldSave;
  }): Promise<ContactFieldSaveResult> => {
    const result = await mutation(args);
    return {
      contactId: result.contactId,
      memberId: result.memberId,
      duplicateMemberIds: result.possibleDuplicates.map((match) => match.memberId),
    };
  };
}

/**
 * Hook to update buddy evaluation section
 */
export function useUpdateBuddyEvaluation() {
  const updateMutation = useSessionMutation(api.reviewForms.updateBuddyEvaluation);

  return async (params: UpdateBuddyEvaluationParams): Promise<void> => {
    await updateMutation(params);
  };
}

/**
 * Hook to update JC reflection section
 */
export function useUpdateJCReflection() {
  const updateMutation = useSessionMutation(api.reviewForms.updateJCReflection);

  return async (params: UpdateJCReflectionParams): Promise<void> => {
    await updateMutation(params);
  };
}

/**
 * Hook to update JC feedback section
 */
export function useUpdateJCFeedback() {
  const updateMutation = useSessionMutation(api.reviewForms.updateJCFeedback);

  return async (params: UpdateJCFeedbackParams): Promise<void> => {
    await updateMutation(params);
  };
}

/**
 * Hook to submit a review form
 */
export function useSubmitReviewForm() {
  const submitMutation = useSessionMutation(api.reviewForms.submitReviewForm);

  return async (formId: Id<'reviewForms'>): Promise<void> => {
    await submitMutation({ formId });
  };
}

/**
 * Hook to delete a review form
 */
export function useDeleteReviewForm() {
  const deleteMutation = useSessionMutation(api.reviewForms.deleteReviewForm);

  return async (formId: Id<'reviewForms'>): Promise<void> => {
    await deleteMutation({ formId });
  };
}

/**
 * Hook to regenerate access tokens (admin only)
 */
export function useRegenerateAccessTokens() {
  const regenerateMutation = useSessionMutation(api.reviewForms.regenerateAccessTokens);

  return async (formId: Id<'reviewForms'>): Promise<RegenerateTokensResponse> => {
    return await regenerateMutation({ formId });
  };
}

/**
 * Hook to toggle response visibility (admin only)
 */
export function useToggleResponseVisibility() {
  const toggleMutation = useSessionMutation(api.reviewForms.toggleResponseVisibility);

  return async (params: {
    formId: Id<'reviewForms'>;
    buddyResponsesVisibleToJC?: boolean;
    jcResponsesVisibleToBuddy?: boolean;
  }): Promise<void> => {
    await toggleMutation(params);
  };
}

/**
 * Hook to get all forms where the current user is a buddy (V2)
 */
export function useReviewFormsByBuddy(year?: number) {
  const forms = useSessionQuery(api.reviewForms.getReviewFormsByBuddy, year ? { year } : {}) as
    ReviewForm[] | undefined;

  return {
    forms,
    isLoading: forms === undefined,
    totalCount: forms?.length || 0,
  };
}

/**
 * Hook to archive a review form (admin only)
 */
export function useArchiveReviewForm() {
  const archiveMutation = useSessionMutation(api.reviewForms.archiveReviewForm);

  return async (formId: Id<'reviewForms'>): Promise<void> => {
    await archiveMutation({ formId });
  };
}

/**
 * Hook to unarchive a review form (admin only)
 */
export function useUnarchiveReviewForm() {
  const unarchiveMutation = useSessionMutation(api.reviewForms.unarchiveReviewForm);

  return async (formId: Id<'reviewForms'>): Promise<void> => {
    await unarchiveMutation({ formId });
  };
}
