import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ContactStage } from '../types';
import {
  AccountMark,
  ContactStageBadge,
  ContactStatusOverlay,
  FullPhone,
  MaskedPhone,
  NotLinkedMark,
} from './DirectoryPrimitives';

const STAGES: ContactStage[] = [
  'contact_only',
  'applicant',
  'candidate',
  'junior_commander',
  'commander',
];
const LABELS = ['CONTACT ONLY', 'APPLICANT', 'CANDIDATE', 'JUNIOR COMMANDER', 'COMMANDER'];

describe('DirectoryPrimitives', () => {
  it('renders every stage label with one square marker', () => {
    STAGES.forEach((stage, index) => {
      const { container, unmount } = render(<ContactStageBadge stage={stage} />);
      expect(screen.getByText(LABELS[index])).toBeInTheDocument();
      const markers = container.querySelectorAll('.size-1\\.5.rounded-none');
      expect(markers).toHaveLength(1);
      unmount();
    });
  });

  it('masks the phone outside the person record', () => {
    render(<MaskedPhone last4="1234" />);
    expect(screen.getByText('•••• 1234')).toBeInTheDocument();
    expect(screen.queryByText('9123 4567')).not.toBeInTheDocument();
  });

  it('renders the full phone only through FullPhone', () => {
    const { rerender } = render(<FullPhone phone="9123 4567" />);
    expect(screen.getByText('9123 4567')).toBeInTheDocument();
    rerender(<FullPhone phone={null} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('renders archived and merged overlays and nothing for active', () => {
    const archived = render(<ContactStatusOverlay status="archived" />);
    expect(screen.getByText('ARCHIVED')).toBeInTheDocument();
    archived.unmount();
    const merged = render(<ContactStatusOverlay status="merged" mergedIntoMemberId="M00012" />);
    expect(screen.getByText('MERGED INTO M00012')).toBeInTheDocument();
    merged.unmount();
    const active = render(<ContactStatusOverlay status="active" />);
    expect(active.container).toBeEmptyDOMElement();
  });

  it('marks a missing account link', () => {
    render(<NotLinkedMark />);
    expect(screen.getByText('Not linked')).toBeInTheDocument();
  });

  it('marks the account link state for the table and the card', () => {
    const linked = render(<AccountMark hasAccount />);
    expect(screen.getByText('Linked')).toBeInTheDocument();
    linked.unmount();
    render(<AccountMark hasAccount={false} />);
    expect(screen.getByText('No account')).toBeInTheDocument();
  });
});
