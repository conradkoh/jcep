/**
 * Unified hook for review form access
 * Handles both session-based (authenticated) and token-based (anonymous) access
 * Provides a consistent interface regardless of access mode
 *
 * Token (link) access is intentional and needs no login.
 * See docs/application/review-form-link-access.md.
 */

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useCallback, useMemo } from 'react';

import type {
  AgeGroup,
  ContactFieldRole,
  ContactFieldSave,
  ContactFieldSaveResult,
  QuestionResponse,
  ReviewForm,
  ReviewFormStatus,
  SectionCompletion,
} from '../types';
import {
  useReviewForm,
  useSubmitReviewForm,
  useUpdateBuddyEvaluation,
  useUpdateJCFeedback,
  useUpdateJCReflection,
  useUpdateParticulars,
  useUpdateParticularsContact,
} from './useReviewForm';
import { useReviewFormByToken } from './useReviewFormByToken';
import {
  useUpdateBuddyEvaluationByToken,
  useUpdateJCFeedbackByToken,
  useUpdateJCReflectionByToken,
  useUpdateParticularsByToken,
  useUpdateParticularsContactByToken,
} from './useTokenMutations';
import {
  isFormCreator,
  resolveContactLinkAccess,
  resolveTokenContactLinkAccess,
} from '../utils/contactLinkAccess';

import { DIRECTORY_MANAGE_PERMISSION, useHasPermission } from '@/application/auth';
import { useCurrentUser } from '@/modules/auth/AuthProvider';

export interface ReviewFormAccessReturn {
  // Data
  form: ReviewForm | null | undefined;
  isLoading: boolean;
  sectionCompletion: SectionCompletion;

  // Permissions
  canEditParticulars: boolean;
  canEditContactLinks: boolean;
  canEditBuddyEvaluation: boolean;
  canEditJCReflection: boolean;
  canEditJCFeedback: boolean;
  canSubmit: boolean;
  isAdmin: boolean;

  // Mutations (unified - work for both session and token access)
  updateParticulars: (args: {
    formId: Id<'reviewForms'>;
    rotationYear?: number;
    rotationNumber?: number;
    ageGroup?: AgeGroup;
    evaluationDate?: number;
  }) => Promise<void>;

  saveContactField: (args: {
    formId: Id<'reviewForms'>;
    role: ContactFieldRole;
    expectedContactId: Id<'contacts'> | null;
    save: ContactFieldSave;
  }) => Promise<ContactFieldSaveResult>;

  updateBuddyEvaluation: (args: {
    formId: Id<'reviewForms'>;
    tasksParticipated: QuestionResponse;
    strengths: QuestionResponse;
    areasForImprovement: QuestionResponse;
    wordsOfEncouragement: QuestionResponse;
  }) => Promise<void>;

  updateJCReflection: (args: {
    formId: Id<'reviewForms'>;
    nextRotationPreference: 'RK' | 'DR' | 'AR' | 'ER';
    activitiesParticipated: QuestionResponse;
    learningsFromJCEP: QuestionResponse;
    whatToDoDifferently: QuestionResponse;
    goalsForNextRotation: QuestionResponse;
  }) => Promise<void>;

  updateJCFeedback: (args: {
    formId: Id<'reviewForms'>;
    gratitudeToBuddy: QuestionResponse;
    programFeedback: QuestionResponse;
  }) => Promise<void>;

  submitForm: ((formId: Id<'reviewForms'>) => Promise<void>) | null;
}

/** A missing form has no status. */
function formStatusOf(form: ReviewForm | null | undefined): ReviewFormStatus | null {
  return form === null || form === undefined ? null : form.status;
}

/** Token access uses the token rule; signed-in access uses the permission rule. */
function resolveFormContactLinkAccess(input: {
  isTokenAccess: boolean;
  form: ReviewForm | null | undefined;
  isAdmin: boolean;
  currentUserId: Id<'users'> | undefined;
  hasDirectoryManage: boolean;
}): boolean {
  const status = formStatusOf(input.form);
  if (input.isTokenAccess) return resolveTokenContactLinkAccess(status);
  return resolveContactLinkAccess({
    isTokenAccess: false,
    status,
    isAdmin: input.isAdmin,
    isCreator: isFormCreator(input.form, input.currentUserId),
    hasDirectoryManage: input.hasDirectoryManage,
  });
}

/**
 * Unified hook for accessing review forms
 * Automatically handles session-based or token-based access
 */
export function useReviewFormAccess(
  formId: Id<'reviewForms'> | null,
  accessToken?: string | null
): ReviewFormAccessReturn {
  const isTokenAccess = !!accessToken;

  // Fetch data using appropriate method
  const sessionData = useReviewForm(isTokenAccess ? null : formId);
  const tokenData = useReviewFormByToken(accessToken);

  const data = isTokenAccess ? tokenData : sessionData;

  const currentUser = useCurrentUser();
  const hasDirectoryManage = useHasPermission(DIRECTORY_MANAGE_PERMISSION);

  // Session-based mutations
  const updateParticularsSession = useUpdateParticulars();
  const updateParticularsContactSession = useUpdateParticularsContact();
  const updateBuddyEvaluationSession = useUpdateBuddyEvaluation();
  const updateJCReflectionSession = useUpdateJCReflection();
  const updateJCFeedbackSession = useUpdateJCFeedback();
  const submitFormSession = useSubmitReviewForm();

  // Token-based mutations
  const updateParticularsToken = useUpdateParticularsByToken(accessToken);
  const updateParticularsContactToken = useUpdateParticularsContactByToken(accessToken);
  const updateBuddyEvaluationToken = useUpdateBuddyEvaluationByToken(accessToken);
  const updateJCReflectionToken = useUpdateJCReflectionByToken(accessToken);
  const updateJCFeedbackToken = useUpdateJCFeedbackByToken(accessToken);

  // Extract permissions (handle type differences)
  const canEditParticulars = useMemo(() => {
    // Token access can edit particulars if form exists and is not submitted
    if (isTokenAccess) {
      // For token access, check if form exists and is not submitted
      const form = tokenData.form;
      return form ? form.status !== 'submitted' : false;
    }
    return 'canEditParticulars' in data ? data.canEditParticulars : false;
  }, [isTokenAccess, tokenData, data]);

  const canEditBuddyEvaluation = useMemo(() => {
    if ('canEditBuddyEvaluation' in data) return data.canEditBuddyEvaluation;
    if ('canEditBuddySection' in data) return data.canEditBuddySection;
    return false;
  }, [data]);

  const canEditJCReflection = useMemo(() => {
    if ('canEditJCReflection' in data) return data.canEditJCReflection;
    if ('canEditJCSection' in data) return data.canEditJCSection;
    return false;
  }, [data]);

  const canEditJCFeedback = useMemo(() => {
    if ('canEditJCFeedback' in data) return data.canEditJCFeedback;
    if ('canEditJCSection' in data) return data.canEditJCSection;
    return false;
  }, [data]);

  const canSubmit = useMemo(() => {
    if (isTokenAccess) return false; // Token access cannot submit
    return true; // Session access can submit if authorized
  }, [isTokenAccess]);

  const isAdmin = useMemo(() => {
    return 'isAdmin' in data ? data.isAdmin : false;
  }, [data]);

  const canEditContactLinks = useMemo(
    () =>
      resolveFormContactLinkAccess({
        isTokenAccess,
        form: data.form,
        isAdmin,
        currentUserId: currentUser?._id,
        hasDirectoryManage,
      }),
    [isTokenAccess, data.form, isAdmin, currentUser, hasDirectoryManage]
  );

  // Create unified mutation functions
  const updateParticulars = useCallback(
    async (args: {
      formId: Id<'reviewForms'>;
      rotationYear?: number;
      rotationNumber?: number;
      ageGroup?: 'RK' | 'DR' | 'AR' | 'ER';
      evaluationDate?: number;
    }) => {
      if (isTokenAccess) {
        await updateParticularsToken(args);
        return;
      }
      await updateParticularsSession(args);
    },
    [isTokenAccess, updateParticularsToken, updateParticularsSession]
  );

  const saveContactField = useCallback(
    async (args: {
      formId: Id<'reviewForms'>;
      role: ContactFieldRole;
      expectedContactId: Id<'contacts'> | null;
      save: ContactFieldSave;
    }) => {
      if (isTokenAccess) {
        if ('create' in args.save) {
          throw new Error('Token access cannot create contacts');
        }
        return await updateParticularsContactToken({
          formId: args.formId,
          role: args.role,
          expectedContactId: args.expectedContactId,
          contactId: args.save.contactId,
        });
      }
      return await updateParticularsContactSession(args);
    },
    [isTokenAccess, updateParticularsContactToken, updateParticularsContactSession]
  );

  const updateBuddyEvaluation = useCallback(
    async (args: {
      formId: Id<'reviewForms'>;
      tasksParticipated: QuestionResponse;
      strengths: QuestionResponse;
      areasForImprovement: QuestionResponse;
      wordsOfEncouragement: QuestionResponse;
    }) => {
      if (isTokenAccess) {
        await updateBuddyEvaluationToken(args);
        return;
      }
      await updateBuddyEvaluationSession(args);
    },
    [isTokenAccess, updateBuddyEvaluationToken, updateBuddyEvaluationSession]
  );

  const updateJCReflection = useCallback(
    async (args: {
      formId: Id<'reviewForms'>;
      nextRotationPreference: 'RK' | 'DR' | 'AR' | 'ER';
      activitiesParticipated: QuestionResponse;
      learningsFromJCEP: QuestionResponse;
      whatToDoDifferently: QuestionResponse;
      goalsForNextRotation: QuestionResponse;
    }) => {
      if (isTokenAccess) {
        // Token access also includes nextRotationPreference
        await updateJCReflectionToken(args);
        return;
      }
      // Session access
      await updateJCReflectionSession(args);
    },
    [isTokenAccess, updateJCReflectionToken, updateJCReflectionSession]
  );

  const updateJCFeedback = useCallback(
    async (args: {
      formId: Id<'reviewForms'>;
      gratitudeToBuddy: QuestionResponse;
      programFeedback: QuestionResponse;
    }) => {
      if (isTokenAccess) {
        await updateJCFeedbackToken(args);
        return;
      }
      await updateJCFeedbackSession(args);
    },
    [isTokenAccess, updateJCFeedbackToken, updateJCFeedbackSession]
  );

  const submitForm = useMemo(() => {
    if (isTokenAccess) return null;
    return submitFormSession;
  }, [isTokenAccess, submitFormSession]);

  return {
    form: data.form,
    isLoading: data.isLoading,
    sectionCompletion: data.sectionCompletion,
    canEditParticulars,
    canEditContactLinks,
    canEditBuddyEvaluation,
    canEditJCReflection,
    canEditJCFeedback,
    canSubmit,
    isAdmin,
    updateParticulars,
    saveContactField,
    updateBuddyEvaluation,
    updateJCReflection,
    updateJCFeedback,
    submitForm,
  };
}
