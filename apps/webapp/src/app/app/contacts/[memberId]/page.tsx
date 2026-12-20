'use client';

import { use } from 'react';

import { DIRECTORY_MANAGE_PERMISSION, RequirePermission } from '@/application/auth';
import { RequireLogin } from '@/modules/auth/RequireLogin';
import { ContactRecordPage } from '@/modules/directory/components/ContactRecordPage';
import { DirectoryErrorBoundary } from '@/modules/directory/components/DirectoryErrorBoundary';
import { DirectoryAccessDenied } from '@/modules/directory/components/DirectoryStateCards';

export default function ContactPage({ params }: { params: Promise<{ memberId: string }> }) {
  const { memberId } = use(params);
  return (
    <RequireLogin>
      <RequirePermission
        permission={DIRECTORY_MANAGE_PERMISSION}
        fallback={<DirectoryAccessDenied />}
      >
        <DirectoryErrorBoundary>
          <ContactRecordPage memberId={memberId} />
        </DirectoryErrorBoundary>
      </RequirePermission>
    </RequireLogin>
  );
}
