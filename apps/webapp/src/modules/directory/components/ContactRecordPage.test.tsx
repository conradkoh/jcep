import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as ConvexReact from 'convex/react';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContactRecord } from '../types';
import { ContactRecordPage } from './ContactRecordPage';
import { DirectoryErrorBoundary } from './DirectoryErrorBoundary';

const AGE_GROUPS = vi.hoisted(() => [
  { code: 'ER', reviewLabel: 'Expedition Rangers', applicationDescription: 'Expedition Rangers' },
]);

const fake = vi.hoisted(() => ({
  record: null as ContactRecord | null,
  audit: {
    results: [] as unknown[],
    status: 'Exhausted',
    loadMore: vi.fn(),
  },
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('convex/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvexReact>();
  return { ...actual, useQuery: () => ({ ready: true, value: AGE_GROUPS }) };
});

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    return getFunctionName(fn) === 'directory/contacts:getContactRecord' ? fake.record : undefined;
  },
  useSessionMutation: (fn: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(fn);
    fake.mutations[name] = fake.mutations[name] ?? vi.fn();
    return fake.mutations[name];
  },
  // The real `listContactAudit` calls `requireContact`, which throws NOT_FOUND for a ref that
  // does not resolve to a contact. A fake that answers every ref cannot catch a page that
  // starts the audit before it checks the record.
  useSessionPaginatedQuery: (
    fn: Parameters<typeof getFunctionName>[0],
    args: { contact?: string } | 'skip'
  ) => {
    if (args === 'skip') return { results: [], status: 'Exhausted', loadMore: vi.fn() };
    if (getFunctionName(fn) === 'directory/contacts:listContactAudit') {
      if (fake.record === null || args.contact !== fake.record.memberId) {
        throw new Error(
          '[CONVEX Q(directory/contacts:listContactAudit)] {"code":"NOT_FOUND","message":"Contact not found"}'
        );
      }
    }
    return fake.audit;
  },
  useSessionAction: () => vi.fn(),
}));

function record(overrides: Partial<ContactRecord> = {}): ContactRecord {
  return {
    contactId: 'c1' as never,
    memberId: 'M00012',
    displayName: 'Jane Tan',
    phoneDisplay: '9123 4567',
    email: 'jane@example.com',
    birthYear: 2001,
    status: 'active',
    stage: 'applicant',
    mergedIntoMemberId: null,
    roles: [{ role: 'applicant', startedAt: 1, endedAt: null, source: 'application' }],
    account: null,
    tags: [],
    legacyCandidateId: null,
    applications: [],
    rotations: [],
    reviewForms: [
      {
        formId: 'f1' as never,
        rotationYear: 2026,
        rotationNumber: 1,
        status: 'in_progress',
        role: 'jc',
        archived: false,
        juniorCommanderName: 'Jane Tan',
        buddyName: 'Dan Lim',
      },
    ],
    latestNextRotationPreference: null,
    openDuplicates: [],
    merges: [],
    ...overrides,
  };
}

beforeEach(() => {
  fake.record = record();
  fake.audit = { results: [], status: 'Exhausted', loadMore: vi.fn() };
  fake.mutations = {};
});

describe('ContactRecordPage', () => {
  it('renders every section title', () => {
    render(<ContactRecordPage memberId="M00012" />);
    [
      'Contact details',
      'Role history',
      'Rotations',
      'Applications',
      'Review forms',
      'Account',
      'Tags',
      'Next rotation preference',
      'Duplicate hints',
      'Merge history',
      'Audit timeline',
    ].forEach((title) => expect(screen.getAllByText(title).length).toBeGreaterThan(0));
  });

  it('renders an ENDED badge on an ended rotation', async () => {
    fake.record = record({
      rotations: [
        {
          historyId: 'h1' as never,
          rotationId: 'r1' as never,
          rotationYear: 2026,
          rotationSlot: 1,
          ageGroup: 'ER' as const,
          applicationId: null,
          startedAt: 1,
          endedAt: 2,
          endReason: 'moved',
          rotationExists: true,
        },
      ],
    });
    render(<ContactRecordPage memberId="M00012" />);
    await userEvent.click(screen.getByRole('tab', { name: 'Rotations' }));
    expect(screen.getAllByText('ENDED').length).toBeGreaterThan(0);
  });

  it('renders the full phone in the details card and no masked phone there', () => {
    render(<ContactRecordPage memberId="M00012" />);
    const card = screen.getAllByText('Contact details')[0].closest('[data-slot="card"]');
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByText('9123 4567')).toBeInTheDocument();
    expect(within(card as HTMLElement).queryByText(/••••/)).not.toBeInTheDocument();
  });

  it('hides promote for a commander', () => {
    fake.record = record({ stage: 'commander' });
    render(<ContactRecordPage memberId="M00012" />);
    expect(screen.queryByRole('button', { name: 'Promote to Commander' })).not.toBeInTheDocument();
  });

  it('renders the archived banner with unarchive', () => {
    fake.record = record({ status: 'archived' });
    fake.audit.results = [
      {
        action: 'archive',
        actorKind: 'system',
        actorUserId: null,
        at: 1,
        changes: [],
        relatedId: null,
      },
    ];
    render(<ContactRecordPage memberId="M00012" />);
    expect(screen.getAllByText(/Archived/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Unarchive' }).length).toBeGreaterThan(0);
  });

  it('renders the merged banner without an Edit action', () => {
    fake.record = record({ status: 'merged', mergedIntoMemberId: 'M00012' });
    render(<ContactRecordPage memberId="M00012" />);
    expect(screen.getByText('Merged into M00012')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('renders not found for a missing record', () => {
    fake.record = null;
    render(
      <DirectoryErrorBoundary>
        <ContactRecordPage memberId="M00099" />
      </DirectoryErrorBoundary>
    );
    expect(screen.getByText('Contact not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Contacts' })).toBeInTheDocument();
    expect(screen.queryByText('Could not load the directory')).not.toBeInTheDocument();
  });

  it('renders not found instead of the error boundary for the reported URL', () => {
    fake.record = null;
    render(
      <DirectoryErrorBoundary>
        <ContactRecordPage memberId="backfill" />
      </DirectoryErrorBoundary>
    );
    expect(screen.getByText('Contact not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Contacts' })).toBeInTheDocument();
    expect(screen.queryByText('Could not load the directory')).not.toBeInTheDocument();
  });

  it('loads the audit trail for a real contact', () => {
    fake.audit.results = [
      {
        action: 'update',
        actorKind: 'system',
        actorUserId: null,
        at: 1,
        changes: [],
        relatedId: null,
      },
    ];
    render(<ContactRecordPage memberId="M00012" />);
    expect(screen.getAllByText('Contact updated').length).toBeGreaterThan(0);
  });

  it('labels a token access link actor in the audit timeline', () => {
    fake.audit.results = [
      {
        action: 'link_review_form',
        actorKind: 'access_link',
        actorUserId: null,
        at: 1,
        changes: [],
        relatedId: null,
      },
    ];
    render(<ContactRecordPage memberId="M00012" />);
    expect(screen.getAllByText(/· Access link$/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/· System$/)).not.toBeInTheDocument();
  });

  it('renders the four tabs at 390', () => {
    render(<ContactRecordPage memberId="M00012" />);
    ['Details', 'Rotations', 'Reviews', 'History'].forEach((tab) => {
      expect(screen.getByRole('tab', { name: tab })).toBeInTheDocument();
    });
  });

  it('renders active tags, removed history, and the legacy candidate id', () => {
    fake.record = record({
      tags: [
        { namespace: 'jcep_batch', value: '2027', startedAt: 1, endedAt: null },
        { namespace: 'jcep_batch', value: '2026', startedAt: 1, endedAt: 2 },
      ],
      legacyCandidateId: 'cand-032',
    });
    render(<ContactRecordPage memberId="M00012" />);
    expect(screen.getAllByText('JCEP batch').length).toBeGreaterThan(0);
    expect(screen.getAllByText('2027').length).toBeGreaterThan(0);
    expect(screen.getAllByText('ENDED').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Legacy candidate ID').length).toBeGreaterThan(0);
    expect(screen.getAllByText('cand-032').length).toBeGreaterThan(0);
  });

  it('shows the empty tags line when the contact has no tags', () => {
    render(<ContactRecordPage memberId="M00012" />);
    expect(screen.getAllByText('No tags yet.').length).toBeGreaterThan(0);
  });

  it('offers the tag editor on the record', () => {
    fake.record = record({
      tags: [{ namespace: 'jcep_batch', value: '2027', startedAt: 1, endedAt: null }],
    });
    render(<ContactRecordPage memberId="M00012" />);
    expect(screen.getAllByRole('button', { name: 'Add tag' }).length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole('button', { name: 'Remove JCEP batch 2027' }).length
    ).toBeGreaterThan(0);
  });

  it('keeps the ended tag row and the legacy candidate id', () => {
    fake.record = record({
      tags: [
        { namespace: 'jcep_batch', value: '2027', startedAt: 1, endedAt: null },
        { namespace: 'jcep_batch', value: '2026', startedAt: 1, endedAt: 2 },
      ],
      legacyCandidateId: 'cand-032',
    });
    render(<ContactRecordPage memberId="M00012" />);
    expect(screen.getAllByText('ENDED').length).toBeGreaterThan(0);
    expect(screen.getAllByText('cand-032').length).toBeGreaterThan(0);
  });
});
