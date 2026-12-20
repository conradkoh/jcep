import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AddContactTagDialog } from './AddContactTagDialog';

const fake = vi.hoisted(() => ({
  add: vi.fn(),
  values: undefined as string[] | undefined,
  valuesFail: false,
  valuesRenders: 0,
}));

vi.mock('../hooks/useDirectory', () => ({
  useContactTagWrites: () => ({ addContactTag: fake.add, removeContactTag: vi.fn() }),
}));

vi.mock('../hooks/useTagValues', () => ({
  useTagValues: () => {
    fake.valuesRenders += 1;
    if (fake.valuesFail) throw new Error('values failed');
    return { values: fake.values, isLoading: fake.values === undefined };
  },
}));

beforeEach(() => {
  fake.add.mockReset().mockResolvedValue({ changed: true });
  fake.values = ['2028', '2027'];
  fake.valuesFail = false;
  fake.valuesRenders = 0;
});

function renderDialog(heldValues: string[] = ['2027']) {
  return render(<AddContactTagDialog memberId="M00012" heldValues={heldValues} disabled={false} />);
}

async function openDialog(heldValues: string[] = ['2027']) {
  renderDialog(heldValues);
  await userEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  return screen.findByRole('dialog');
}

describe('AddContactTagDialog', () => {
  it('does not read the values query until the dialog opens', async () => {
    renderDialog();
    expect(fake.valuesRenders).toBe(0);
    await userEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    await screen.findByRole('dialog');
    expect(fake.valuesRenders).toBeGreaterThan(0);
  });

  it('lists only years the contact does not hold and adds a picked year', async () => {
    const dialog = await openDialog();
    expect(within(dialog).getByText('2028')).toBeInTheDocument();
    expect(within(dialog).queryByText('2027')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: '2028' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add tag' }));
    await waitFor(() =>
      expect(fake.add).toHaveBeenCalledWith({ contact: 'M00012', tag: 'jcep_batch:2028' })
    );
  });

  it('says so when no other batch year exists', async () => {
    fake.values = ['2027'];
    const dialog = await openDialog();
    expect(within(dialog).getByText('No other batch years.')).toBeInTheDocument();
  });

  it('adds a typed year that no contact holds yet', async () => {
    const dialog = await openDialog();
    await userEvent.type(within(dialog).getByLabelText('New batch year'), '2099');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add tag' }));
    await waitFor(() =>
      expect(fake.add).toHaveBeenCalledWith({ contact: 'M00012', tag: 'jcep_batch:2099' })
    );
  });

  it('refuses a year the contact already holds', async () => {
    const dialog = await openDialog();
    await userEvent.type(within(dialog).getByLabelText('New batch year'), '2027');
    expect(within(dialog).getByText('This contact already holds 2027.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add tag' })).toBeDisabled();
  });

  it('refuses a year outside the registry range', async () => {
    const dialog = await openDialog();
    await userEvent.type(within(dialog).getByLabelText('New batch year'), '0999');
    expect(
      within(dialog).getByText('Enter a four-digit year from 1000 to 9999.')
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add tag' })).toBeDisabled();
  });

  it('disables the submit on a partial year and keeps the hint', async () => {
    const dialog = await openDialog();
    await userEvent.type(within(dialog).getByLabelText('New batch year'), '20');
    expect(within(dialog).getByText('Four digits, 1000 to 9999.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add tag' })).toBeDisabled();
    expect(fake.add).not.toHaveBeenCalled();
  });

  it('keeps the year field when the values query fails', async () => {
    fake.valuesFail = true;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const dialog = await openDialog();
    expect(
      within(dialog).getByText('Batch years did not load. Enter a year below.')
    ).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('New batch year'), '2099');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add tag' }));
    await waitFor(() =>
      expect(fake.add).toHaveBeenCalledWith({ contact: 'M00012', tag: 'jcep_batch:2099' })
    );
    spy.mockRestore();
  });

  it('shows the archived rejection inside the dialog', async () => {
    fake.add.mockRejectedValue(
      new Error('{"code":"INVALID_INPUT","message":"Contact is archived"}')
    );
    const dialog = await openDialog();
    await userEvent.type(within(dialog).getByLabelText('New batch year'), '2099');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add tag' }));
    expect(
      await within(dialog).findByText('Archived contacts cannot receive new tags.')
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
