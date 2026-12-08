'use client';

import { DIRECTORY_MANAGE_PERMISSION, RequirePermission } from '@/application/auth';
import { RequireLogin } from '@/modules/auth/RequireLogin';
import { DirectoryErrorBoundary } from '@/modules/directory/components/DirectoryErrorBoundary';
import { DirectoryListPage } from '@/modules/directory/components/DirectoryListPage';
import { DirectoryAccessDenied } from '@/modules/directory/components/DirectoryStateCards';

export default function ContactsPage() {
  return (
    <RequireLogin>
      <RequirePermission
        permission={DIRECTORY_MANAGE_PERMISSION}
        fallback={<DirectoryAccessDenied />}
      >
        <DirectoryErrorBoundary>
          <DirectoryListPage />
        </DirectoryErrorBoundary>
      </RequirePermission>
    </RequireLogin>
  );
}
