import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Toaster } from './sonner';

vi.mock('next-themes', () => ({
  useTheme: () => ({ theme: 'light' }),
}));

describe('Toaster', () => {
  it('renders the notification region', () => {
    render(<Toaster />);

    expect(screen.getByRole('region', { name: /notifications/i })).toBeInTheDocument();
  });
});
