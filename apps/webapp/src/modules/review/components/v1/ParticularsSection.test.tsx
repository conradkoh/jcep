import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ParticularsSection } from './ParticularsSection';
import type { ReviewForm } from '../../types';

const fake = vi.hoisted(() => ({
  rows: [] as unknown[],
  mutate: vi.fn(),
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    if (getFunctionName(fn) === 'directory/contacts:listContacts') {
      return { items: fake.rows, nextCursor: null, truncated: false };
    }
    return undefined;
  },
  useSessionMutation: () => fake.mutate,
  useSessionPaginatedQuery: () => undefined,
  useSessionAction: () => vi.fn(),
}));

vi.mock('convex/react', () => ({
  useQuery: () => undefined,
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const FORM: ReviewForm = {
  _id: 'f1' as ReviewForm['_id'],
  _creationTime: 1,
  schemaVersion: 1,
  buddyAccessToken: 'buddy-token',
  jcAccessToken: 'jc-token',
  tokenExpiresAt: null,
  buddyResponsesVisibleToJC: false,
  jcResponsesVisibleToBuddy: false,
  visibilityChangedAt: null,
  visibilityChangedBy: null,
  rotationYear: 2025,
  rotationNumber: 1,
  buddyUserId: null,
  buddyName: 'Alex Tan',
  juniorCommanderUserId: null,
  juniorCommanderName: 'Tan Ah Kow',
  buddyContactId: 'c1' as ReviewForm['buddyContactId'],
  juniorCommanderContactId: null,
  buddyMemberId: 'M00042',
  juniorCommanderMemberId: null,
  ageGroup: 'RK',
  evaluationDate: Date.UTC(2026, 0, 15),
  nextRotationPreference: null,
  buddyEvaluation: null,
  jcReflection: null,
  jcFeedback: null,
  status: 'not_started',
  submittedAt: null,
  submittedBy: null,
  createdBy: 'u1' as ReviewForm['createdBy'],
};

const AGE_GROUP_OPTIONS = [
  { code: 'RK' as const, reviewLabel: 'Ranger Kids', applicationDescription: 'Rangers Kids' },
  { code: 'DR' as const, reviewLabel: 'Discovery Rangers', applicationDescription: 'Discovery' },
];

const onUpdate = vi.fn();
const onSaveContact = vi.fn();

function renderSection(overrides: Partial<Parameters<typeof ParticularsSection>[0]> = {}) {
  return render(
    <ParticularsSection
      form={FORM}
      canEdit
      canEditContactLinks
      canManageDirectory
      onUpdate={onUpdate}
      onSaveContact={onSaveContact}
      buddyName={FORM.buddyName}
      juniorCommanderName={FORM.juniorCommanderName}
      ageGroup={FORM.ageGroup}
      isSubmitted={false}
      ageGroupOptions={AGE_GROUP_OPTIONS}
      {...overrides}
    />
  );
}

function cellFor(label: string): HTMLElement {
  const labelNode = screen.getByText(label, { exact: true });
  const cell = labelNode.closest('div.flex-1')?.parentElement;
  if (!(cell instanceof HTMLElement)) throw new Error(`No cell for ${label}`);
  return cell;
}

async function editRotationAndSave(container: HTMLElement) {
  await userEvent.click(within(cellFor('Rotation')).getByRole('button'));
  const check = container.querySelector('.lucide-check')?.closest('button');
  if (!(check instanceof HTMLElement)) throw new Error('Rotation save button missing');
  await userEvent.click(check);
}

beforeEach(() => {
  fake.rows = [];
  fake.mutate.mockReset();
  onUpdate.mockReset();
  onUpdate.mockResolvedValue(undefined);
  onSaveContact.mockReset();
});

describe('ParticularsSection', () => {
  it('renders both contact fields with no inline name inputs', () => {
    const { container } = renderSection();
    expect(screen.getByText('Alex Tan', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Tan Ah Kow', { exact: true })).toBeInTheDocument();
    expect(screen.getByText(/Alex Tan & Tan Ah Kow \(Ranger Kids\)/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(container.querySelectorAll('input')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Edit Buddy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Junior Commander' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'M00042' })).toHaveAttribute(
      'href',
      '/app/contacts/M00042'
    );
    expect(screen.getByText('Not linked')).toBeInTheDocument();
    expect(container.querySelectorAll('.lucide-pencil')).toHaveLength(5);
  });

  it('hides the name pencils when the viewer cannot edit contact links but keeps the other fields', () => {
    const { container } = renderSection({ canEditContactLinks: false });
    expect(screen.queryByRole('button', { name: 'Edit Buddy' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Junior Commander' })).not.toBeInTheDocument();
    expect(container.querySelectorAll('.lucide-pencil')).toHaveLength(3);
    expect(screen.getByText('Alex Tan', { exact: true })).toBeInTheDocument();
  });

  it('keeps other particulars editable and sends no names in the onUpdate payload', async () => {
    const { container } = renderSection();
    await editRotationAndSave(container);
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    const payload = onUpdate.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toEqual({ rotationYear: 2025, rotationNumber: 1 });
    expect(payload).not.toHaveProperty('buddyName');
    expect(payload).not.toHaveProperty('juniorCommanderName');
  });

  it('shows read-only member IDs without a link when directory:manage is absent', () => {
    renderSection({ canManageDirectory: false, canEditContactLinks: false });
    expect(screen.getByText('M00042').tagName).toBe('SPAN');
    expect(screen.queryByRole('link', { name: 'M00042' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Buddy' })).not.toBeInTheDocument();
  });

  it('hides the name pencils on a submitted form and keeps the Submitted badge', () => {
    renderSection({
      isSubmitted: true,
      canEdit: false,
      canEditContactLinks: false,
      form: { ...FORM, status: 'submitted' },
    });
    expect(screen.getByText('Submitted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Buddy' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Junior Commander' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'M00042' })).toBeInTheDocument();
  });

  it('shows plain member IDs and both name pencils on the token route while keeping other edits', async () => {
    const { container } = renderSection({
      accessToken: 'token-1',
      canEditContactLinks: true,
      canManageDirectory: false,
      canEdit: true,
    });
    expect(screen.getByRole('button', { name: 'Edit Buddy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Junior Commander' })).toBeInTheDocument();
    expect(screen.getByText('M00042').tagName).toBe('SPAN');
    expect(screen.queryByRole('link', { name: 'M00042' })).not.toBeInTheDocument();
    expect(screen.getByText('Not linked')).toBeInTheDocument();
    expect(screen.getByText('Alex Tan', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Tan Ah Kow', { exact: true })).toBeInTheDocument();
    expect(container.querySelectorAll('.lucide-pencil')).toHaveLength(5);

    await editRotationAndSave(container);
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate.mock.calls[0][0]).toEqual({ rotationYear: 2025, rotationNumber: 1 });
  });

  it('hides the name pencils and keeps plain member IDs on a submitted token form', () => {
    renderSection({
      accessToken: 'token-1',
      canEdit: false,
      canEditContactLinks: false,
      canManageDirectory: false,
      isSubmitted: true,
      form: { ...FORM, status: 'submitted' },
    });
    expect(screen.getByText('Submitted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Buddy' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Junior Commander' })).not.toBeInTheDocument();
    expect(screen.getByText('M00042').tagName).toBe('SPAN');
    expect(screen.queryByRole('link', { name: 'M00042' })).not.toBeInTheDocument();
    expect(screen.getByText('Not linked')).toBeInTheDocument();
  });

  it('shows the duplicate alert after a create and clears it when a field dialog opens', async () => {
    fake.rows = [];
    onSaveContact.mockResolvedValueOnce({
      contactId: 'c9',
      memberId: 'M00099',
      duplicateMemberIds: ['M00012', 'M00013'],
    });
    renderSection();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Buddy' }));
    await userEvent.type(
      await screen.findByPlaceholderText('Search by name, member ID, phone or email'),
      'New Buddy'
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Create commander contact “New Buddy”' })
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create and link' }));

    expect(
      await screen.findByText('This contact may duplicate M00012, M00013.')
    ).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveClass(
      'border-amber-300',
      'bg-amber-50',
      'text-amber-900',
      'dark:border-amber-900',
      'dark:bg-amber-950/20',
      'dark:text-amber-200'
    );
    expect(screen.getByRole('link', { name: 'Open record' })).toHaveAttribute(
      'href',
      '/app/contacts/M00099'
    );

    await userEvent.click(screen.getByRole('button', { name: 'Edit Junior Commander' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('saves the Junior Commander selection through onSaveContact with the current link', async () => {
    fake.rows = [
      {
        contactId: 'c2',
        memberId: 'M00077',
        displayName: 'Tan Ah Kow Jr',
        stage: 'contact_only',
        phoneLast4: null,
        birthYear: null,
      },
    ];
    onSaveContact.mockResolvedValueOnce({
      contactId: 'c2',
      memberId: 'M00077',
      duplicateMemberIds: [],
    });
    renderSection();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Junior Commander' }));
    await userEvent.type(
      await screen.findByPlaceholderText('Search by name, member ID, phone or email'),
      'Tan'
    );
    await userEvent.click(await screen.findByRole('button', { name: /Tan Ah Kow Jr/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaveContact).toHaveBeenCalledTimes(1));
    expect(onSaveContact).toHaveBeenCalledWith({
      role: 'juniorCommander',
      expectedContactId: null,
      save: { contactId: 'c2' },
    });
  });
});
