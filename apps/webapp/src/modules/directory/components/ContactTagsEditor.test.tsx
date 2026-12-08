import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContactRecord } from '../types';
import { ContactTagsEditor } from './ContactTagsEditor';

const fake = vi.hoisted(() => ({
  add: vi.fn(),
  remove: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('../hooks/useDirectory', () => ({
  useContactTagWrites: () => ({ addContactTag: fake.add, removeContactTag: fake.remove }),
}));

vi.mock('../hooks/useTagValues', () => ({
  useTagValues: () => ({ values: ['2028', '2027'], isLoading: false }),
}));

vi.mock('sonner', () => ({ toast: fake.toast }));

const TAGS: ContactRecord['tags'] = [
  { namespace: 'jcep_batch', value: '2027', startedAt: 1, endedAt: null },
  { namespace: 'jcep_batch', value: '2026', startedAt: 1, endedAt: 2 },
];

function renderEditor(status: ContactRecord['status']) {
  return render(
    <ContactTagsEditor memberId="M00012" tags={TAGS} legacyCandidateId={null} status={status} />
  );
}

beforeEach(() => {
  fake.add.mockReset().mockResolvedValue({ changed: true });
  fake.remove.mockReset().mockResolvedValue({ changed: true });
  fake.toast.success.mockReset();
  fake.toast.error.mockReset();
});

describe('ContactTagsEditor', () => {
  it('keeps the ended row and the legacy block out of the controls', () => {
    renderEditor('active');
    expect(screen.getAllByText('ENDED').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Remove JCEP batch 2026' })).toBeNull();
  });

  it('removes a tag and offers Undo on an active contact', async () => {
    renderEditor('active');
    await userEvent.click(screen.getByRole('button', { name: 'Remove JCEP batch 2027' }));
    await waitFor(() =>
      expect(fake.remove).toHaveBeenCalledWith({ contact: 'M00012', tag: 'jcep_batch:2027' })
    );
    expect(fake.toast.success).toHaveBeenCalledWith(
      'JCEP batch 2027 removed',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) })
    );
  });

  it('restores the tag when Undo runs', async () => {
    renderEditor('active');
    await userEvent.click(screen.getByRole('button', { name: 'Remove JCEP batch 2027' }));
    const options = fake.toast.success.mock.calls[0]?.[1] as {
      action: { onClick: () => void };
    };
    options.action.onClick();
    await waitFor(() =>
      expect(fake.add).toHaveBeenCalledWith({ contact: 'M00012', tag: 'jcep_batch:2027' })
    );
    await waitFor(() =>
      expect(fake.toast.success).toHaveBeenCalledWith('JCEP batch 2027 restored')
    );
  });

  it('moves focus to Add tag after a removal on an active contact', async () => {
    renderEditor('active');
    await userEvent.click(screen.getByRole('button', { name: 'Remove JCEP batch 2027' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add tag' })).toHaveFocus());
  });

  it('disables Add tag, shows the reason and keeps removal on an archived contact', () => {
    renderEditor('archived');
    expect(screen.getByRole('button', { name: 'Add tag' })).toBeDisabled();
    expect(screen.getByText('Archived contacts cannot receive new tags.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove JCEP batch 2027' })).toBeEnabled();
  });

  it('offers no Undo on an archived contact', async () => {
    renderEditor('archived');
    await userEvent.click(screen.getByRole('button', { name: 'Remove JCEP batch 2027' }));
    await waitFor(() =>
      expect(fake.toast.success).toHaveBeenCalledWith('JCEP batch 2027 removed', undefined)
    );
  });

  it('disables Add tag and renders no removal on a merged contact', () => {
    renderEditor('merged');
    expect(screen.getByRole('button', { name: 'Add tag' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Remove JCEP batch/ })).toBeNull();
  });

  it('shows the failure inline and keeps the tag', async () => {
    fake.remove.mockRejectedValue(
      new Error('{"code":"INVALID_INPUT","message":"Contact was merged"}')
    );
    renderEditor('active');
    await userEvent.click(screen.getByRole('button', { name: 'Remove JCEP batch 2027' }));
    expect(await screen.findByText('This contact was merged.')).toBeInTheDocument();
    expect(screen.getAllByText('2027').length).toBeGreaterThan(0);
  });
});
