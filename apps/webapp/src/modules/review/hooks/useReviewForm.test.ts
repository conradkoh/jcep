import { renderHook } from '@testing-library/react';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReviewForm } from '../types';
import { useReviewForm, useUpdateParticularsContact } from './useReviewForm';

/** Mutable boundary for the Convex session hooks. */
const convex = vi.hoisted(() => ({
  form: null as ReviewForm | null | undefined,
  auth: undefined as
    | {
        state: 'authenticated';
        permissions: string[];
        user: { _id: string };
      }
    | undefined,
  mutation: vi.fn(),
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (_query: unknown, args: unknown) =>
    typeof args === 'object' && args !== null && 'formId' in args ? convex.form : convex.auth,
  useSessionMutation: () => convex.mutation,
}));

const FORM_ID = 'form-1' as Id<'reviewForms'>;

function baseForm(overrides: Partial<ReviewForm> = {}): ReviewForm {
  return {
    _id: FORM_ID,
    _creationTime: 0,
    schemaVersion: 1,
    buddyAccessToken: 'buddy-token',
    jcAccessToken: 'jc-token',
    tokenExpiresAt: null,
    buddyResponsesVisibleToJC: false,
    jcResponsesVisibleToBuddy: false,
    visibilityChangedAt: null,
    visibilityChangedBy: null,
    rotationYear: 2026,
    rotationNumber: 1,
    buddyUserId: null,
    buddyName: 'Buddy',
    juniorCommanderUserId: null,
    juniorCommanderName: 'Junior',
    ageGroup: 'RK',
    evaluationDate: 0,
    nextRotationPreference: null,
    buddyEvaluation: null,
    jcReflection: null,
    jcFeedback: null,
    status: 'in_progress',
    submittedAt: null,
    submittedBy: null,
    createdBy: 'admin' as Id<'users'>,
    ...overrides,
  };
}

beforeEach(() => {
  convex.auth = {
    state: 'authenticated',
    permissions: [],
    user: { _id: 'someone' },
  };
  convex.mutation.mockReset();
});

describe('useReviewForm edit rights', () => {
  it('allows the JC section through viewerAccess with null user IDs', () => {
    convex.form = baseForm({
      viewerAccess: { isAdmin: false, isBuddy: false, isJC: true },
    });

    const { result } = renderHook(() => useReviewForm(FORM_ID));

    expect(result.current.canEditJCSection).toBe(true);
    expect(result.current.canEditBuddySection).toBe(false);
  });

  it('allows the buddy section through viewerAccess', () => {
    convex.form = baseForm({
      viewerAccess: { isAdmin: false, isBuddy: true, isJC: false },
    });

    const { result } = renderHook(() => useReviewForm(FORM_ID));

    expect(result.current.canEditBuddySection).toBe(true);
    expect(result.current.canEditJCSection).toBe(false);
  });

  it('allows both sections for an admin viewer and keeps isAdmin from auth state', () => {
    convex.auth = {
      state: 'authenticated',
      permissions: ['reviews:manage'],
      user: { _id: 'admin' },
    };
    convex.form = baseForm({
      viewerAccess: { isAdmin: true, isBuddy: false, isJC: false },
    });

    const { result } = renderHook(() => useReviewForm(FORM_ID));

    expect(result.current.isAdmin).toBe(true);
    expect(result.current.canEditBuddySection).toBe(true);
    expect(result.current.canEditJCSection).toBe(true);
  });

  it('refuses both sections after submission', () => {
    convex.form = baseForm({
      status: 'submitted',
      viewerAccess: { isAdmin: true, isBuddy: true, isJC: true },
    });

    const { result } = renderHook(() => useReviewForm(FORM_ID));

    expect(result.current.canEditBuddySection).toBe(false);
    expect(result.current.canEditJCSection).toBe(false);
  });
});

describe('useUpdateParticularsContact', () => {
  it('maps the returned possible duplicates to duplicate member IDs', async () => {
    convex.mutation.mockResolvedValueOnce({
      contactId: 'c9',
      memberId: 'M00099',
      possibleDuplicates: [
        { contactId: 'c1', memberId: 'M00012', reasons: ['name'] },
        { contactId: 'c2', memberId: 'M00013', reasons: ['phone'] },
      ],
    });
    const { result } = renderHook(() => useUpdateParticularsContact());

    const saved = await result.current({
      formId: FORM_ID,
      role: 'buddy',
      expectedContactId: null,
      save: { create: { displayName: 'New Buddy' } },
    });

    expect(saved).toEqual({
      contactId: 'c9',
      memberId: 'M00099',
      duplicateMemberIds: ['M00012', 'M00013'],
    });
    expect(convex.mutation).toHaveBeenCalledWith({
      formId: FORM_ID,
      role: 'buddy',
      expectedContactId: null,
      save: { create: { displayName: 'New Buddy' } },
    });
  });
});
