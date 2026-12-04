import type { ReactNode } from 'react';
import { Suspense } from 'react';

import { ReviewFormBackLink } from '@/modules/review/components/ReviewFormBackLink';

/**
 * Layout component for review form pages.
 * Provides a consistent layout with a back button navigation header.
 *
 * @param children - The page content to render within the layout
 */
export default function ReviewFormLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-border bg-card">
        <div className="container mx-auto max-w-7xl px-6 py-4">
          {/* Reserve the header height while search parameters load. */}
          <Suspense fallback={<div className="h-8" aria-hidden="true" />}>
            <ReviewFormBackLink />
          </Suspense>
        </div>
      </div>
      {children}
    </div>
  );
}
