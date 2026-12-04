'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

import { buttonVariants } from '@/components/ui/button';
import { REVIEW_LIST_PATH, resolveReviewReturnTo } from '@/modules/review/utils/reviewNavigation';

/**
 * Back link for a review form page.
 * Returns to Review Management with its tab state when the URL says so.
 * Otherwise returns to Review Forms.
 */
export function ReviewFormBackLink() {
  const params = useSearchParams();
  const href = resolveReviewReturnTo(params.get('returnTo'), params);

  return (
    <Link href={href} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
      <ArrowLeft className="mr-2 h-4 w-4" />
      {href === REVIEW_LIST_PATH ? 'Back to Review Forms' : 'Back to Review Management'}
    </Link>
  );
}
