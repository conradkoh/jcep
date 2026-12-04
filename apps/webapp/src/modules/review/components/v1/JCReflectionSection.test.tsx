import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as ConvexReact from 'convex/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { JCReflectionSection } from './JCReflectionSection';
import type { ReviewForm } from '../../types';

// `AgeGroupSelect` reads the public option catalogue through Convex. This section test does not
// exercise that query, so stand in at the Convex adapter boundary with a ready catalogue.
vi.mock('convex/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvexReact>();
  return {
    ...actual,
    useQuery: () => ({
      ready: true,
      value: [
        { code: 'RK', reviewLabel: 'Ranger Kids', applicationDescription: 'Rangers Kids' },
        {
          code: 'DR',
          reviewLabel: 'Discovery Rangers',
          applicationDescription: 'Discovery Rangers',
        },
        {
          code: 'AR',
          reviewLabel: 'Adventure Rangers',
          applicationDescription: 'Adventure Rangers',
        },
        {
          code: 'ER',
          reviewLabel: 'Expedition Rangers',
          applicationDescription: 'Expedition Rangers',
        },
      ],
    }),
  };
});

/**
 * Deliberately suffixed: the read-only assertions fail if the section stops reading the
 * projection prop. `AgeGroupSelect` still reads the catalogue through the Convex mock above.
 */
const AGE_GROUP_OPTIONS = [
  {
    code: 'RK' as const,
    reviewLabel: 'Ranger Kids (catalogue)',
    applicationDescription: 'Rangers Kids',
  },
  {
    code: 'DR' as const,
    reviewLabel: 'Discovery Rangers (catalogue)',
    applicationDescription: 'Discovery Rangers',
  },
  {
    code: 'AR' as const,
    reviewLabel: 'Adventure Rangers (catalogue)',
    applicationDescription: 'Adventure Rangers',
  },
  {
    code: 'ER' as const,
    reviewLabel: 'Expedition Rangers (catalogue)',
    applicationDescription: 'Expedition Rangers',
  },
];

const createMockForm = (overrides?: Partial<ReviewForm>): ReviewForm => ({
  // biome-ignore lint/suspicious/noExplicitAny: Test mock requires type assertion
  _id: 'test-form-id' as any,
  _creationTime: Date.now(),
  schemaVersion: 1,
  buddyAccessToken: 'token1',
  jcAccessToken: 'token2',
  tokenExpiresAt: null,
  buddyResponsesVisibleToJC: false,
  jcResponsesVisibleToBuddy: false,
  visibilityChangedAt: null,
  visibilityChangedBy: null,
  rotationYear: 2025,
  rotationNumber: 1,
  // biome-ignore lint/suspicious/noExplicitAny: Test mock requires type assertion
  buddyUserId: 'buddy-id' as any,
  buddyName: 'Test Buddy',
  // biome-ignore lint/suspicious/noExplicitAny: Test mock requires type assertion
  juniorCommanderUserId: 'jc-id' as any,
  juniorCommanderName: 'Test JC',
  ageGroup: 'RK',
  evaluationDate: Date.now(),
  nextRotationPreference: null,
  buddyEvaluation: null,
  jcReflection: null,
  jcFeedback: null,
  status: 'not_started',
  submittedAt: null,
  submittedBy: null,
  // biome-ignore lint/suspicious/noExplicitAny: Test mock requires type assertion
  createdBy: 'admin-id' as any,
  ...overrides,
});

describe('JCReflectionSection', () => {
  describe('Autosave functionality', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('should save text field changes with current nextRotationPreference', async () => {
      const mockUpdate = vi.fn().mockResolvedValue(undefined);
      const form = createMockForm({
        nextRotationPreference: 'DR',
        jcReflection: {
          activitiesParticipated: { questionText: 'Q1', answer: '' },
          learningsFromJCEP: { questionText: 'Q2', answer: '' },
          whatToDoDifferently: { questionText: 'Q3', answer: '' },
          goalsForNextRotation: { questionText: 'Q4', answer: '' },
          completedAt: Date.now(),
          // biome-ignore lint/suspicious/noExplicitAny: Test mock requires type assertion
          completedBy: 'jc-id' as any,
        },
      });

      render(
        <JCReflectionSection
          form={form}
          canEdit={true}
          onUpdate={mockUpdate}
          ageGroupOptions={AGE_GROUP_OPTIONS}
        />
      );

      // Click edit button
      const editButton = screen.getByRole('button', { name: /edit/i });
      await userEvent.click(editButton);

      // Type in first textarea
      const textarea = screen.getByPlaceholderText(/Explain why these activities/i);
      await userEvent.clear(textarea);
      await userEvent.type(textarea, 'New activity text');

      // Wait for autosave
      await waitFor(
        () => {
          expect(mockUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
              nextRotationPreference: 'DR', // Should include current value
              activitiesParticipated: expect.objectContaining({
                answer: 'New activity text',
              }),
            })
          );
        },
        { timeout: 2500 }
      );
    });
  });

  describe('Read-only mode', () => {
    it('should display nextRotationPreference value when set', () => {
      const form = createMockForm({
        nextRotationPreference: 'DR',
        jcReflection: {
          activitiesParticipated: { questionText: 'Q1', answer: 'Activity' },
          learningsFromJCEP: { questionText: 'Q2', answer: 'Learning' },
          whatToDoDifferently: { questionText: 'Q3', answer: 'Different' },
          goalsForNextRotation: { questionText: 'Q4', answer: 'Goals' },
          completedAt: Date.now(),
          // biome-ignore lint/suspicious/noExplicitAny: Test mock requires type assertion
          completedBy: 'jc-id' as any,
        },
      });

      render(
        <JCReflectionSection
          form={form}
          canEdit={false}
          onUpdate={vi.fn()}
          ageGroupOptions={AGE_GROUP_OPTIONS}
        />
      );

      expect(screen.getByText('Discovery Rangers (catalogue)')).toBeInTheDocument();
    });

    it('should not show nextRotationPreference when null', () => {
      const form = createMockForm({
        nextRotationPreference: null,
        jcReflection: null,
      });

      render(
        <JCReflectionSection
          form={form}
          canEdit={false}
          onUpdate={vi.fn()}
          ageGroupOptions={AGE_GROUP_OPTIONS}
        />
      );

      expect(
        screen.queryByText(/Discovery Rangers|Ranger Kids|Adventure Rangers|Expedition Rangers/)
      ).not.toBeInTheDocument();
    });
  });
});
