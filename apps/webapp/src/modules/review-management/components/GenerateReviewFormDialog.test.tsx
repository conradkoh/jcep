import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GenerateReviewFormDialog } from './GenerateReviewFormDialog';

const fake = vi.hoisted(() => ({
  createForm: vi.fn(),
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionMutation: () => fake.createForm,
  useSessionQuery: () => undefined,
}));

vi.mock('@/modules/directory/components/CommanderPicker', () => ({
  CommanderPicker: ({ onChange }: { value: unknown; onChange: (row: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onChange({
          contactId: 'c1',
          memberId: 'M00012',
          displayName: 'Commander Buddy',
          stage: 'commander',
          phoneLast4: null,
          birthYear: null,
        })
      }
    >
      Pick commander
    </button>
  ),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const rotation = {
  _id: 'r1',
  _creationTime: 1,
  rotationYear: 2026,
  rotationQuarter: 1,
  evaluationDate: 1000,
  createdAt: 1000,
  createdBy: 'u1',
};
const participant = {
  participantId: 'p1' as never,
  fullName: 'Junior Commander',
  ageGroup: 'RK' as const,
};
const ageGroupOptions = [
  { code: 'RK' as const, reviewLabel: 'Ranger Kids', applicationDescription: 'Rangers Kids' },
];

function renderDialog() {
  return render(
    <GenerateReviewFormDialog
      open
      onOpenChange={vi.fn()}
      rotation={rotation as never}
      participant={participant}
      ageGroupOptions={ageGroupOptions}
    />
  );
}

beforeEach(() => {
  fake.createForm.mockReset();
  fake.createForm.mockResolvedValue({ formId: 'f1' });
});

describe('GenerateReviewFormDialog', () => {
  it('uses a commander picker instead of a free-text buddy field', () => {
    renderDialog();
    expect(screen.queryByLabelText('Buddy Name')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Buddy' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pick commander' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate Form' })).toBeDisabled();
  });

  it('sends the selected contact with the form payload', async () => {
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Pick commander' }));
    expect(screen.getByRole('button', { name: 'Generate Form' })).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Generate Form' }));
    const payload = fake.createForm.mock.calls[0][0];
    expect(payload).toMatchObject({
      buddyContactId: 'c1',
      rotationParticipantId: 'p1',
    });
    expect(payload).not.toHaveProperty('buddyName');
    expect(payload).not.toHaveProperty('juniorCommanderName');
  });

  it('renders the server refusal in a destructive alert', async () => {
    fake.createForm.mockRejectedValueOnce(new Error('Buddy must be a commander contact'));
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Pick commander' }));
    await userEvent.click(screen.getByRole('button', { name: 'Generate Form' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Buddy must be a commander contact');
    expect(alert).toHaveClass('bg-card', 'text-destructive');
  });
});
