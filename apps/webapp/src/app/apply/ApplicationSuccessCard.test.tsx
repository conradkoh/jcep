import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ApplicationSuccessCard } from './ApplicationSuccessCard';

describe('ApplicationSuccessCard', () => {
  it('shows the confirmation and the member ID from the submission result', () => {
    render(<ApplicationSuccessCard memberId="M00012" />);

    expect(screen.getByRole('heading', { name: 'Application Submitted!' })).toBeInTheDocument();
    expect(screen.getByText(/Your member ID is/)).toBeInTheDocument();
    expect(screen.getByText('M00012')).toBeInTheDocument();
  });

  it('shows no member ID line when the result has none', () => {
    render(<ApplicationSuccessCard memberId={null} />);

    expect(screen.queryByText(/Your member ID is/)).not.toBeInTheDocument();
  });
});
