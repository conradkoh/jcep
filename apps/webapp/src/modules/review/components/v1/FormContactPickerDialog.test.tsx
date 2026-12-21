import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FormContactPickerDialog } from './FormContactPickerDialog';

import type { ContactPickerRow } from '@/modules/directory/types';

const fake = vi.hoisted(() => ({
  rows: [] as ContactPickerRow[],
  queries: [] as unknown[],
  loading: false,
  mutate: vi.fn(),
  toast: vi.fn(),
  tokenResult: undefined as unknown,
  tokenQueries: [] as { name: string; args: unknown }[],
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    if (getFunctionName(fn) === 'directory/contacts:listContacts') {
      fake.queries.push(args);
      return fake.loading ? undefined : { items: fake.rows, nextCursor: null, truncated: false };
    }
    return undefined;
  },
  useSessionMutation: () => fake.mutate,
  useSessionPaginatedQuery: () => undefined,
  useSessionAction: () => vi.fn(),
}));

vi.mock('convex/react', () => ({
  useQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    fake.tokenQueries.push({ name: getFunctionName(fn), args });
    return fake.tokenResult;
  },
}));

vi.mock('sonner', () => ({
  toast: { success: fake.toast, error: vi.fn() },
}));

const ROW: ContactPickerRow = {
  contactId: 'c1' as ContactPickerRow['contactId'],
  memberId: 'M00042',
  displayName: 'Alex Tan',
  stage: 'commander',
  phoneLast4: '7788',
  birthYear: 2001,
};

const PARTIAL: ContactPickerRow = {
  ...ROW,
  contactId: 'c2' as ContactPickerRow['contactId'],
  memberId: 'M00077',
  displayName: 'Alexa Tan',
  phoneLast4: '1234',
  birthYear: null,
};

const onOpenChange = vi.fn();
const onLink = vi.fn();
const onCreateAndLink = vi.fn();
const onCreated = vi.fn();

function renderDialog(
  role: 'buddy' | 'juniorCommander' = 'buddy',
  options: { currentLinked?: boolean; currentName?: string; accessToken?: string } = {}
) {
  return render(
    <FormContactPickerDialog
      open
      onOpenChange={onOpenChange}
      role={role}
      currentName={options.currentName ?? 'Alex Tan'}
      currentLinked={options.currentLinked ?? false}
      accessToken={options.accessToken}
      onLink={onLink}
      onCreateAndLink={onCreateAndLink}
      onCreated={onCreated}
    />
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function openSelectedRow(term = 'Alex') {
  await userEvent.type(
    screen.getByPlaceholderText('Search by name, member ID, phone or email'),
    term
  );
  await userEvent.click(await screen.findByRole('button', { name: /Alex Tan/ }));
}

beforeEach(() => {
  fake.rows = [ROW];
  fake.queries = [];
  fake.loading = false;
  fake.mutate.mockReset();
  fake.toast.mockReset();
  fake.tokenResult = undefined;
  fake.tokenQueries = [];
  onOpenChange.mockReset();
  onLink.mockReset();
  onCreateAndLink.mockReset();
  onCreated.mockReset();
  onLink.mockResolvedValue(undefined);
});

describe('FormContactPickerDialog', () => {
  it('renders the Buddy frame, exact copy, and a disabled Save', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass(
      'fixed',
      'inset-0',
      'z-50',
      'h-full',
      'w-full',
      'sm:h-[min(85vh,36rem)]',
      'sm:max-h-[36rem]',
      'sm:w-[32rem]',
      'sm:max-w-[32rem]'
    );
    expect(document.querySelector('[data-slot="fixed-size-dialog-title"]')).toHaveTextContent(
      'Edit Buddy'
    );
    expect(document.querySelector('[data-slot="fixed-size-dialog-description"]')).toHaveTextContent(
      'Search active commander contacts, or create one from the name you type.'
    );
    expect(document.querySelector('[data-slot="fixed-size-dialog-content"]')).toBeInTheDocument();
    expect(document.querySelector('[data-slot="fixed-size-dialog-actions"]')).toBeInTheDocument();
    expect(screen.getByText('Current: Alex Tan · Not linked')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('Search by name, member ID, phone or email')
    ).toBeInTheDocument();
    expect(screen.getByText('Type at least 2 characters.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('shows the Current line without Not linked for a linked contact', () => {
    renderDialog('buddy', { currentLinked: true });
    expect(screen.getByText('Current: Alex Tan')).toBeInTheDocument();
  });

  it('asks for two characters before sending a query and hides the create action', async () => {
    renderDialog();
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'A'
    );
    expect(screen.getByText('Type at least 2 characters.')).toBeInTheDocument();
    expect(fake.queries).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('shows Searching… without a create action while results are pending', async () => {
    fake.loading = true;
    const { rerender } = renderDialog();
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'Al'
    );
    expect(await screen.findByText('Searching…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
    fake.loading = false;
    rerender(
      <FormContactPickerDialog
        open
        onOpenChange={onOpenChange}
        role="buddy"
        currentName="Alex Tan"
        currentLinked={false}
        onLink={onLink}
        onCreateAndLink={onCreateAndLink}
        onCreated={onCreated}
      />
    );
    expect(await screen.findByText('Alex Tan')).toBeInTheDocument();
  });

  it('queries the commander scope, lists partial matches, and offers the typed create action', async () => {
    fake.rows = [PARTIAL];
    renderDialog();
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'Alex'
    );
    expect(await screen.findByText('Alexa Tan')).toBeInTheDocument();
    expect(screen.getByText('M00077')).toBeInTheDocument();
    expect(screen.getByText('•••• 1234')).toBeInTheDocument();
    expect(screen.getByText('COMMANDER')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Create commander contact “Alex”' })
    ).toBeInTheDocument();
    expect(fake.queries[0]).toEqual({
      search: 'Alex',
      filters: { status: 'active', stage: 'commander' },
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(document.body.textContent).not.toContain('@');
  });

  it('shows the exact-match line and no create action for multiple exact matches', async () => {
    fake.rows = [ROW, { ...ROW, contactId: 'c3' as ContactPickerRow['contactId'] }];
    renderDialog();
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      '  alex   TAN '
    );
    expect(
      await screen.findByText('A contact with this name already exists. Select one below.')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Alex Tan/ })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('selects a row without writing, then saves once with Saving… disabled state', async () => {
    const pending = deferred<void>();
    onLink.mockReturnValueOnce(pending.promise);
    renderDialog();
    await openSelectedRow();

    expect(onLink).not.toHaveBeenCalled();
    expect(screen.getByText('Alex Tan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeEnabled();

    await userEvent.click(save);
    expect(onLink).toHaveBeenCalledTimes(1);
    expect(onLink).toHaveBeenCalledWith('c1');
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();

    pending.resolve();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(fake.toast).toHaveBeenCalledWith('Buddy linked to M00042');
    expect(fake.mutate).not.toHaveBeenCalled();
  });

  it('closes with no save on Cancel, Escape, the header close button, and the overlay', async () => {
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    renderDialog();
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    renderDialog();
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    if (!overlay) throw new Error('Dialog overlay missing');
    await userEvent.click(overlay);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(onLink).not.toHaveBeenCalled();
  });

  it('switches to the create step with the trimmed term and hides the commander checkbox', async () => {
    fake.rows = [];
    renderDialog();
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'New Buddy'
    );
    expect(await screen.findByText('No commander contacts match “New Buddy”.')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Create commander contact “New Buddy”' })
    );

    expect(document.querySelector('[data-slot="fixed-size-dialog-title"]')).toHaveTextContent(
      'Create commander contact'
    );
    expect(document.querySelector('[data-slot="fixed-size-dialog-description"]')).toHaveTextContent(
      'This contact gets the Commander role. It links to the Buddy field in the same save.'
    );
    expect(screen.getByLabelText('Display name')).toHaveValue('New Buddy');
    expect(screen.queryByLabelText('Also add the Commander role')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to search' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create and link' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Back to search' }));
    expect(screen.getByPlaceholderText('Search by name, member ID, phone or email')).toHaveValue(
      'New Buddy'
    );
  });

  it('shows the create validation messages and sends nothing while errors exist', async () => {
    fake.rows = [];
    renderDialog();
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'New Buddy'
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Create commander contact “New Buddy”' })
    );

    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'not-an-email' } });
    fireEvent.change(screen.getByLabelText('Birth year'), { target: { value: '1800' } });
    await userEvent.click(screen.getByRole('button', { name: 'Create and link' }));

    expect(screen.getByText('Enter a display name.')).toBeInTheDocument();
    expect(screen.getByText('Enter an email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter a year between 1900 and 2200.')).toBeInTheDocument();
    expect(onCreateAndLink).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Display name'), {
      target: { value: 'x'.repeat(161) },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Create and link' }));
    expect(screen.getByText('Use 160 characters or fewer.')).toBeInTheDocument();
    expect(onCreateAndLink).not.toHaveBeenCalled();
  });

  it('creates and links once with only the provided optional fields', async () => {
    fake.rows = [];
    const pending = deferred<{
      contactId: ContactPickerRow['contactId'];
      memberId: string;
      duplicateMemberIds: string[];
    }>();
    onCreateAndLink.mockReturnValueOnce(pending.promise);
    renderDialog();
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'New Buddy'
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Create commander contact “New Buddy”' })
    );
    await userEvent.type(screen.getByLabelText('Phone'), '9123 4567');
    await userEvent.type(screen.getByLabelText('Birth year'), '2001');

    await userEvent.click(screen.getByRole('button', { name: 'Create and link' }));
    expect(onCreateAndLink).toHaveBeenCalledTimes(1);
    expect(onCreateAndLink).toHaveBeenCalledWith({
      displayName: 'New Buddy',
      phone: '9123 4567',
      birthYear: 2001,
    });
    expect(screen.getByRole('button', { name: 'Creating…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back to search' })).toBeDisabled();

    const result = {
      contactId: 'c9' as ContactPickerRow['contactId'],
      memberId: 'M00099',
      duplicateMemberIds: [],
    };
    pending.resolve(result);
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onCreated).toHaveBeenCalledWith(result);
    expect(fake.toast).toHaveBeenCalledWith('Buddy linked to M00099');
    expect(fake.mutate).not.toHaveBeenCalled();
  });

  it.each([
    [
      'CONFLICT',
      'Form link changed',
      'The contact link changed since you opened this field. Close the dialog and open the field again.',
      'reload',
    ],
    [
      'CONFLICT',
      'Form was submitted',
      'This form was submitted. The name cannot change.',
      'reload',
    ],
    [
      'INVALID_INPUT',
      'Contact is archived',
      'This contact is archived. Choose another contact.',
      'retry',
    ],
    [
      'INVALID_INPUT',
      'Contact was merged',
      'This contact was merged. Choose another contact.',
      'retry',
    ],
    [
      'INVALID_INPUT',
      'Buddy must be a commander contact',
      'This contact is not a commander. Choose a commander contact.',
      'retry',
    ],
    [
      'FORBIDDEN',
      'Forbidden: missing permission directory:manage',
      'You do not have permission to change this name.',
      'reload',
    ],
    ['INTERNAL', 'boom', 'The link was not saved. Try again.', 'retry'],
  ])('maps the link refusal %s/%s to %s', async (code, message, expected, kind) => {
    onLink.mockRejectedValueOnce({ data: { code, message } });
    renderDialog();
    await openSelectedRow();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(expected);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(fake.toast).not.toHaveBeenCalled();
    if (kind === 'reload') {
      expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
      expect(document.querySelector('[data-slot="fixed-size-dialog-close"]')).toBeNull();
    } else {
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
      expect(document.querySelector('[data-slot="fixed-size-dialog-close"]')).not.toBeNull();
    }
  });

  it.each([
    [
      'CONFLICT',
      'Contact with this name already exists',
      'A contact with this name already exists. Select it from the search.',
    ],
    ['INTERNAL', 'boom', 'The contact was not created. The form is unchanged. Try again.'],
  ])('maps the create refusal %s/%s to retry copy', async (code, message, expected) => {
    fake.rows = [];
    onCreateAndLink.mockRejectedValueOnce({ data: { code, message } });
    renderDialog();
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'New Buddy'
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Create commander contact “New Buddy”' })
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create and link' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(expected);
    expect(screen.getByRole('button', { name: 'Create and link' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Back to search' })).toBeEnabled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('uses the Junior Commander copy and directory scope', async () => {
    fake.rows = [];
    renderDialog('juniorCommander', { currentLinked: true, currentName: 'Tan Ah Kow' });
    expect(document.querySelector('[data-slot="fixed-size-dialog-title"]')).toHaveTextContent(
      'Edit Junior Commander'
    );
    expect(document.querySelector('[data-slot="fixed-size-dialog-description"]')).toHaveTextContent(
      'Search active contacts, or create one from the name you type.'
    );
    expect(screen.getByText('Current: Tan Ah Kow')).toBeInTheDocument();

    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'Tan'
    );
    expect(await screen.findByText('No contacts match “Tan”.')).toBeInTheDocument();
    expect(fake.queries[0]).toEqual({
      search: 'Tan',
      filters: {},
      paginationOpts: { numItems: 20, cursor: null },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Create contact “Tan”' }));
    expect(document.querySelector('[data-slot="fixed-size-dialog-title"]')).toHaveTextContent(
      'Create contact'
    );
    expect(document.querySelector('[data-slot="fixed-size-dialog-description"]')).toHaveTextContent(
      'This contact links to the Junior Commander field in the same save.'
    );
  });

  it('ignores Escape and the header close button while saving', async () => {
    const pending = deferred<void>();
    onLink.mockReturnValueOnce(pending.promise);
    renderDialog();
    await openSelectedRow();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();

    await userEvent.keyboard('{Escape}');
    const close = document.querySelector('[data-slot="fixed-size-dialog-close"]');
    if (!(close instanceof HTMLElement)) throw new Error('Header close button missing');
    await userEvent.click(close);
    expect(onOpenChange).not.toHaveBeenCalled();

    pending.resolve();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

describe('FormContactPickerDialog token route', () => {
  const TOKEN = 'buddy-token';
  const NO_MATCH = (term: string) =>
    `No contact matches “${term}”. Only a signed-in editor can add a new contact. Check the spelling or ask an administrator to add the contact.`;

  async function typeTokenTerm(value: string) {
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      value
    );
  }

  it('shows the token title and description for Buddy and Junior Commander', () => {
    const { unmount } = renderDialog('buddy', {
      accessToken: TOKEN,
      currentLinked: true,
      currentName: 'Alex Tan',
    });
    expect(document.querySelector('[data-slot="fixed-size-dialog-title"]')).toHaveTextContent(
      'Edit Buddy'
    );
    expect(document.querySelector('[data-slot="fixed-size-dialog-description"]')).toHaveTextContent(
      'Search active commander contacts.'
    );
    expect(screen.getByText('Current: Alex Tan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
    unmount();

    renderDialog('juniorCommander', { accessToken: TOKEN });
    expect(document.querySelector('[data-slot="fixed-size-dialog-title"]')).toHaveTextContent(
      'Edit Junior Commander'
    );
    expect(document.querySelector('[data-slot="fixed-size-dialog-description"]')).toHaveTextContent(
      'Search active contacts.'
    );
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('asks for two characters before querying the token endpoint', async () => {
    renderDialog('buddy', { accessToken: TOKEN });
    await typeTokenTerm('A');
    expect(screen.getByText('Type at least 2 characters.')).toBeInTheDocument();
    expect(fake.tokenQueries).toHaveLength(0);
    expect(fake.queries).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('shows Searching… while the token query is pending', async () => {
    fake.tokenResult = undefined;
    renderDialog('buddy', { accessToken: TOKEN });
    await typeTokenTerm('Al');
    expect(await screen.findByText('Searching…')).toBeInTheDocument();
    expect(fake.tokenQueries[0]).toEqual({
      name: 'reviewForms:listContactOptionsByToken',
      args: { accessToken: TOKEN, role: 'buddy', search: 'Al' },
    });
    expect(fake.queries).toHaveLength(0);
  });

  it('shows the no-match message and no create action for zero rows', async () => {
    fake.tokenResult = { rows: [], refusal: null };
    renderDialog('buddy', { accessToken: TOKEN });
    await typeTokenTerm('Nobody');
    expect(await screen.findByText(NO_MATCH('Nobody'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(fake.queries).toHaveLength(0);
  });

  it('shows partial rows and the no-match message below them with no create action', async () => {
    fake.tokenResult = { rows: [PARTIAL], refusal: null };
    renderDialog('buddy', { accessToken: TOKEN });
    await typeTokenTerm('Alex');
    expect(await screen.findByText('Alexa Tan')).toBeInTheDocument();
    expect(screen.getByText(NO_MATCH('Alex'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('shows the exact-match line and no no-match message for an exact match', async () => {
    fake.tokenResult = {
      rows: [ROW, { ...ROW, contactId: 'c3' as ContactPickerRow['contactId'] }],
      refusal: null,
    };
    renderDialog('buddy', { accessToken: TOKEN });
    await typeTokenTerm('  alex   TAN ');
    expect(
      await screen.findByText('A contact with this name already exists. Select one below.')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Alex Tan/ })).toHaveLength(2);
    expect(screen.queryByText(NO_MATCH('alex   TAN'))).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('selects a token row and saves the link once', async () => {
    fake.tokenResult = { rows: [ROW], refusal: null };
    renderDialog('buddy', { accessToken: TOKEN });
    await typeTokenTerm('Alex');
    await userEvent.click(await screen.findByRole('button', { name: /Alex Tan/ }));

    expect(onLink).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeEnabled();

    await userEvent.click(save);
    expect(onLink).toHaveBeenCalledTimes(1);
    expect(onLink).toHaveBeenCalledWith('c1');
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(fake.toast).toHaveBeenCalledWith('Buddy linked to M00042');
    expect(onCreateAndLink).not.toHaveBeenCalled();
  });

  it('closes with no write on Cancel', async () => {
    renderDialog('buddy', { accessToken: TOKEN });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(onLink).not.toHaveBeenCalled();
    expect(onCreateAndLink).not.toHaveBeenCalled();
  });

  it('disables Cancel and ignores Escape while saving', async () => {
    fake.tokenResult = { rows: [ROW], refusal: null };
    const pending = deferred<void>();
    onLink.mockReturnValueOnce(pending.promise);
    renderDialog('buddy', { accessToken: TOKEN });
    await typeTokenTerm('Alex');
    await userEvent.click(await screen.findByRole('button', { name: /Alex Tan/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange).not.toHaveBeenCalled();

    pending.resolve();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it.each([
    [
      'CONFLICT',
      'Form link changed',
      'The contact link changed since you opened this field. Close the dialog and open the field again.',
      'reload',
    ],
    [
      'CONFLICT',
      'Form was submitted',
      'This form was submitted. The name cannot change.',
      'reload',
    ],
    [
      'UNAUTHORIZED',
      'Access link is invalid or has expired',
      'This access link is invalid or has expired. Please contact your administrator for a new link.',
      'reload',
    ],
    [
      'INVALID_INPUT',
      'Contact is archived',
      'This contact is archived. Choose another contact.',
      'retry',
    ],
    [
      'INVALID_INPUT',
      'Contact was merged',
      'This contact was merged. Choose another contact.',
      'retry',
    ],
    [
      'INVALID_INPUT',
      'Buddy must be a commander contact',
      'This contact is not a commander. Choose a commander contact.',
      'retry',
    ],
    ['INTERNAL', 'boom', 'The link was not saved. Try again.', 'retry'],
  ])('maps the token save refusal %s/%s to %s', async (code, message, expected, kind) => {
    onLink.mockRejectedValueOnce({ data: { code, message } });
    fake.tokenResult = { rows: [ROW], refusal: null };
    renderDialog('buddy', { accessToken: TOKEN });
    await typeTokenTerm('Alex');
    await userEvent.click(await screen.findByRole('button', { name: /Alex Tan/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(expected);
    expect(onOpenChange).not.toHaveBeenCalled();
    if (kind === 'reload') {
      expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
      expect(document.querySelector('[data-slot="fixed-size-dialog-close"]')).toBeNull();
    } else {
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
      expect(document.querySelector('[data-slot="fixed-size-dialog-close"]')).not.toBeNull();
    }
  });

  it.each([
    [
      'invalid_token',
      'This access link is invalid or has expired. Please contact your administrator for a new link.',
    ],
    ['form_submitted', 'This form was submitted. The name cannot change.'],
  ])(
    'shows the search refusal %s Alert, hides the picker, and shows Close',
    async (refusal, expected) => {
      fake.tokenResult = { rows: [], refusal };
      renderDialog('buddy', { accessToken: TOKEN });
      await typeTokenTerm('Al');

      expect(await screen.findByRole('alert')).toHaveTextContent(expected);
      expect(
        screen.queryByPlaceholderText('Search by name, member ID, phone or email')
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
      expect(document.querySelector('[data-slot="fixed-size-dialog-close"]')).toBeNull();
    }
  );

  it('never renders a create action or ContactForm on the token route', async () => {
    fake.tokenResult = { rows: [], refusal: null };
    renderDialog('buddy', { accessToken: TOKEN });
    await typeTokenTerm('Nobody');

    expect(await screen.findByText(NO_MATCH('Nobody'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back to search' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument();
    expect(onCreateAndLink).not.toHaveBeenCalled();
  });

  it('queries the Junior Commander scope for the token route', async () => {
    fake.tokenResult = { rows: [ROW], refusal: null };
    renderDialog('juniorCommander', { accessToken: TOKEN });
    await typeTokenTerm('Al');

    expect(await screen.findByText('Alex Tan')).toBeInTheDocument();
    expect(fake.tokenQueries[0]).toEqual({
      name: 'reviewForms:listContactOptionsByToken',
      args: { accessToken: TOKEN, role: 'juniorCommander', search: 'Al' },
    });
    expect(fake.queries).toHaveLength(0);
  });
});
