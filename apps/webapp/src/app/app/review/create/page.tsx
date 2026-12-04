'use client';

import { useSearchParams } from 'next/navigation';

import { useAuthState } from '@/modules/auth/AuthProvider';
import { RequireLogin } from '@/modules/auth/RequireLogin';
import { ReviewFormCreate } from '@/modules/review/components/v1/ReviewFormCreate';
import { resolveReviewReturnTo } from '@/modules/review/utils/reviewNavigation';

/**
 * Content component for the review form creation page.
 */
// fallow-ignore-next-line complexity
function ReviewCreatePageContent() {
  const authState = useAuthState();
  const searchParams = useSearchParams();
  const redirectTo = resolveReviewReturnTo(searchParams.get('returnTo'));

  if (!authState || authState.state !== 'authenticated') {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-7xl p-6">
      <ReviewFormCreate currentUserId={authState.user._id} redirectTo={redirectTo} />
    </div>
  );
}

/**
 * Review form creation page component.
 * Requires authentication and displays the form creation interface.
 */
export default function ReviewCreatePage() {
  return (
    <RequireLogin>
      <ReviewCreatePageContent />
    </RequireLogin>
  );
}
