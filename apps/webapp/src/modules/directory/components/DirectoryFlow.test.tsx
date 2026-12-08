import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as ConvexReact from 'convex/react';
import { getFunctionName } from 'convex/server';
import { toast } from 'sonner';
import { describe, expect, it, vi } from 'vitest';

import { ContactRecordPage } from './ContactRecordPage';
import { DirectoryListPage } from './DirectoryListPage';
import { SelfRecordPage } from './SelfRecordPage';

const AGE_GROUPS = vi.hoisted(() => [
  { code: 'ER', reviewLabel: 'Expedition Rangers', applicationDescription: 'Expedition Rangers' },
]);

/** In-memory directory behind the Convex boundary. Every mutation bumps the store version. */
const fake = vi.hoisted(() => {
  const contacts = new Map<string, Record<string, unknown>>();
  const listeners = new Set<() => void>();
  const state = {
    version: 0,
    serial: 0,
    account: null as null | {
      userId: string;
      name: string;
      email: string;
      linkedMemberId: string | null;
    },
  };
  const emit = () => {
    state.version += 1;
    listeners.forEach((listener) => listener());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const snapshot = () => state.version;
  const row = (contact: Record<string, unknown>) => ({
    contactId: contact.contactId,
    memberId: contact.memberId,
    displayName: contact.displayName,
    stage: contact.stage,
    status: 'active',
    phoneLast4: null,
    birthYear: null,
    hasAccount: contact.account !== null,
    possibleDuplicate: false,
    tags: [],
  });
  const record = (contact: Record<string, unknown>) => ({
    contactId: contact.contactId,
    memberId: contact.memberId,
    displayName: contact.displayName,
    phoneDisplay: null,
    email: null,
    birthYear: null,
    status: 'active',
    stage: contact.stage,
    mergedIntoMemberId: null,
    roles: [{ role: 'applicant', startedAt: 1, endedAt: null, source: 'application' }],
    account: contact.account,
    tags: [],
    legacyCandidateId: null,
    applications: [],
    rotations: [],
    reviewForms: [],
    latestNextRotationPreference: null,
    openDuplicates: [],
    merges: [],
  });
  const pages = new Map<string, unknown>();
  return { contacts, state, emit, subscribe, snapshot, row, record, pages };
});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('convex/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvexReact>();
  return { ...actual, useQuery: () => ({ ready: true, value: AGE_GROUPS }) };
});

vi.mock('convex-helpers/react/sessions', async () => {
  const React = await import('react');
  const useStore = () => React.useSyncExternalStore(fake.subscribe, fake.snapshot);
  const noop = () => undefined;
  return {
    useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
      useStore();
      if (args === 'skip') return undefined;
      switch (getFunctionName(fn)) {
        case 'directory/contacts:listContacts': {
          const term = String((args as { search?: string }).search ?? '').toLowerCase();
          const key = `${fake.state.version}|${term}`;
          if (!fake.pages.has(key)) {
            fake.pages.set(key, {
              items: [...fake.contacts.values()]
                .filter((contact) => String(contact.displayName).toLowerCase().includes(term))
                .map(fake.row),
              nextCursor: null,
              truncated: false,
            });
          }
          return fake.pages.get(key);
        }
        case 'directory/contacts:getContactRecord': {
          const found = fake.contacts.get(String((args as { contact: string }).contact));
          return found ? fake.record(found) : null;
        }
        case 'directory/accounts:searchAccountsForLinking':
          return fake.state.account ? [fake.state.account] : [];
        case 'directory/accounts:getMyContactRecord': {
          const found = [...fake.contacts.values()].find((contact) => contact.account !== null);
          return found
            ? {
                memberId: found.memberId,
                displayName: found.displayName,
                stage: found.stage,
                roles: [{ role: 'applicant', startedAt: 1, endedAt: null }],
                rotations: [],
                reviewForms: [
                  {
                    formId: 'f1',
                    rotationYear: 2026,
                    rotationNumber: 1,
                    status: 'complete',
                    role: 'jc',
                  },
                ],
              }
            : null;
        }
        default:
          return undefined;
      }
    },
    useSessionMutation: (fn: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(fn);
      if (name === 'directory/contacts:createContact') {
        return async (input: { displayName: string }) => {
          fake.state.serial += 1;
          const memberId = `M${String(fake.state.serial).padStart(5, '0')}`;
          const contact = {
            contactId: `c${fake.state.serial}`,
            memberId,
            displayName: input.displayName,
            stage: 'contact_only',
            account: null,
          };
          fake.contacts.set(memberId, contact);
          fake.emit();
          return { contactId: contact.contactId, memberId, possibleDuplicates: [] };
        };
      }
      if (name === 'directory/accounts:linkAccount') {
        return async () => {
          const memberId = 'M00001';
          const contact = fake.contacts.get(memberId);
          if (contact && fake.state.account) {
            fake.contacts.set(memberId, { ...contact, account: fake.state.account });
            fake.emit();
          }
          return { contactId: 'c1', userId: 'u1' };
        };
      }
      return noop;
    },
    useSessionPaginatedQuery: () => ({ results: [], status: 'Exhausted', loadMore: noop }),
    useSessionAction: () => async () => undefined,
  };
});

describe('DirectoryFlow', () => {
  it('walks create, open record, link account, and self record', async () => {
    vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
    fake.contacts.clear();
    fake.state.serial = 0;
    fake.state.account = {
      userId: 'u1',
      name: 'Alex Tan',
      email: 'alex@example.com',
      linkedMemberId: null,
    };

    const list = render(<DirectoryListPage />);
    await userEvent.type(
      screen.getByPlaceholderText('Search name, member ID, phone or email'),
      'Alex'
    );
    await waitFor(() =>
      expect(screen.getByText('No contacts match these filters')).toBeInTheDocument()
    );
    await userEvent.click(screen.getAllByRole('button', { name: /Create Contact/ })[0]);
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Display name'), 'Alex Tan');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create Contact' }));
    await waitFor(() => expect(screen.getAllByText('M00001').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Alex Tan').length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/•••• \d{5,}/);
    list.unmount();

    const record = render(<ContactRecordPage memberId="M00001" />);
    expect((await screen.findAllByText('Contact details')).length).toBeGreaterThan(0);
    expect(screen.getByText('Alex Tan')).toBeInTheDocument();
    expect((await screen.findAllByText('No account linked.')).length).toBeGreaterThan(0);

    await userEvent.click(screen.getAllByRole('button', { name: 'Link account' })[0]);
    const linkDialog = await screen.findByRole('dialog');
    await userEvent.type(within(linkDialog).getByPlaceholderText('Search name or email'), 'al');
    await userEvent.click(await within(linkDialog).findByRole('button', { name: /Alex Tan/ }));
    await userEvent.click(within(linkDialog).getByRole('button', { name: 'Link account' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Account linked to M00001'));
    expect((await screen.findAllByText('Alex Tan')).length).toBeGreaterThan(0);
    record.unmount();

    const self = render(<SelfRecordPage />);
    expect(await screen.findByText('CONTACT ONLY')).toBeInTheDocument();
    expect(screen.getByText('APPLICANT')).toBeInTheDocument();
    expect(self.container.textContent).not.toContain('@');
    expect(self.container.textContent).not.toContain('••••');
  });
});
