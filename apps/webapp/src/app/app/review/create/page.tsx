'use client';

import { useSearchParams } from 'next/navigation';

import { REVIEWS_MANAGE_PERMISSION, RequirePermission } from '@/application/auth';
import { RequireLogin } from '@/modules/auth/RequireLogin';
import { ReviewFormCreate } from '@/modules/review/components/v1/ReviewFormCreate';
import { resolveReviewReturnTo } from '@/modules/review/utils/reviewNavigation';

/**
 * Content component for the review form creation page.
 */
function ReviewCreatePageContent() {
  const searchParams = useSearchParams();
  const redirectTo = resolveReviewReturnTo(searchParams.get('returnTo'));

  return (
    <div className="container mx-auto max-w-7xl p-6">
      <ReviewFormCreate redirectTo={redirectTo} />
    </div>
  );
}

/**
 * Review form creation page. Creation is an admin task, so it needs `reviews:manage`.
 */
export default function ReviewCreatePage() {
  return (
    <RequireLogin>
      <RequirePermission permission={REVIEWS_MANAGE_PERMISSION}>
        <ReviewCreatePageContent />
      </RequirePermission>
    </RequireLogin>
  );
}
