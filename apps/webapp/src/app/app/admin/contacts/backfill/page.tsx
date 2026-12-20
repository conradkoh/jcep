'use client';

import { DIRECTORY_MANAGE_PERMISSION, RequirePermission } from '@/application/auth';
import { RequireLogin } from '@/modules/auth/RequireLogin';
import { BackfillReportPage } from '@/modules/directory/components/BackfillReportPage';
import { DirectoryErrorBoundary } from '@/modules/directory/components/DirectoryErrorBoundary';
import { DirectoryAccessDenied } from '@/modules/directory/components/DirectoryStateCards';

export default function BackfillPage() {
  return (
    <RequireLogin>
      <RequirePermission
        permission={DIRECTORY_MANAGE_PERMISSION}
        fallback={<DirectoryAccessDenied />}
      >
        <DirectoryErrorBoundary>
          <BackfillReportPage />
        </DirectoryErrorBoundary>
      </RequirePermission>
    </RequireLogin>
  );
}
