'use client';

import Link from 'next/link';

import { REVIEWS_MANAGE_PERMISSION, RequirePermission } from '@/application/auth';
import { buttonVariants } from '@/components/ui/button';
import { RequireLogin } from '@/modules/auth/RequireLogin';
import { ReviewManagementDashboard } from '@/modules/review-management/components/ReviewManagementDashboard';

function ReviewManagementPageContent() {
  return (
    <div className="container mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex justify-end">
        <Link href="/app" className={buttonVariants({ variant: 'outline' })}>
          Back to Dashboard
        </Link>
      </div>
      <ReviewManagementDashboard />
    </div>
  );
}

/**
 * Admin page for managing all JCEP review forms.
 * Requires system administrator access.
 */
export default function ReviewManagementPage() {
  return (
    <RequireLogin>
      <RequirePermission permission={REVIEWS_MANAGE_PERMISSION}>
        <ReviewManagementPageContent />
      </RequirePermission>
    </RequireLogin>
  );
}
