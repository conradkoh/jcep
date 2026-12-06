import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as ConvexReact from 'convex/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewFormCreate } from './ReviewFormCreate';

const fake = vi.hoisted(() => ({ createForm: vi.fn(), push: vi.fn(), error: vi.fn() }));

vi.mock('convex-helpers/react/sessions', () => ({ useSessionMutation: () => fake.createForm }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: fake.push, back: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: fake.error } }));
vi.mock('convex/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvexReact>();
  return {
    ...actual,
    useQuery: () => ({
      ready: true,
      value: [
        { code: 'RK', reviewLabel: 'Ranger Kids', applicationDescription: 'Rangers Kids' },
        { code: 'DR', reviewLabel: 'Discovery Rangers', applicationDescription: 'Discovery' },
        { code: 'AR', reviewLabel: 'Adventure Rangers', applicationDescription: 'Adventure' },
        { code: 'ER', reviewLabel: 'Expedition Rangers', applicationDescription: 'Expedition' },
      ],
    }),
  };
});
vi.mock('@/modules/directory/components/CommanderPicker', () => ({
  CommanderPicker: ({ onChange }: { value: unknown; onChange: (row: unknown) => void }) => (
    <button type="button" onClick={() => onChange(BUDDY)}>
      Pick buddy
    </button>
  ),
}));
vi.mock('@/modules/directory/components/ContactPicker', () => ({
  ContactPicker: ({ onChange }: { value: unknown; onChange: (row: unknown) => void }) => (
    <button type="button" onClick={() => onChange(JUNIOR_COMMANDER)}>
      Pick junior commander
    </button>
  ),
}));

const BUDDY = {
  contactId: 'c-buddy',
  memberId: 'M00021',
  displayName: 'Commander Buddy',
  stage: 'commander' as const,
  phoneLast4: null,
  birthYear: null,
};
const JUNIOR_COMMANDER = {
  contactId: 'c-jc',
  memberId: 'M00022',
  displayName: 'Junior Commander',
  stage: 'junior_commander' as const,
  phoneLast4: null,
  birthYear: null,
};

beforeEach(() => {
  fake.createForm.mockReset();
  fake.createForm.mockResolvedValue({ formId: 'f1' });
  fake.push.mockReset();
  fake.error.mockReset();
});

describe('ReviewFormCreate', () => {
  it('creates from the contact pickers and sends no typed names', async () => {
    render(<ReviewFormCreate />);
    expect(screen.getByRole('button', { name: 'Create Form' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Pick buddy' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pick junior commander' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Form' }));

    const payload = fake.createForm.mock.calls[0][0];
    expect(payload).toMatchObject({
      buddyContactId: 'c-buddy',
      juniorCommanderContactId: 'c-jc',
      buddyUserId: null,
      juniorCommanderUserId: null,
    });
    expect(payload).not.toHaveProperty('buddyName');
    expect(payload).not.toHaveProperty('juniorCommanderName');
    expect(fake.push).toHaveBeenCalledWith('/app/review');
  });

  it('has no typed-name input for either person', () => {
    render(<ReviewFormCreate />);
    expect(screen.queryByLabelText('Buddy Name')).toBeNull();
    expect(screen.queryByLabelText('Junior Commander Name')).toBeNull();
    expect(screen.queryByPlaceholderText("Enter Buddy's name")).toBeNull();
    expect(screen.queryByPlaceholderText("Enter Junior Commander's name")).toBeNull();
  });

  it('shows the server refusal as an error toast and stays on the page', async () => {
    fake.createForm.mockRejectedValueOnce(new Error('Buddy must be a commander contact'));
    render(<ReviewFormCreate />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick buddy' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pick junior commander' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Form' }));

    expect(fake.error).toHaveBeenCalledWith('Buddy must be a commander contact');
    expect(fake.push).not.toHaveBeenCalled();
  });
});
