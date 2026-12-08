'use client';

import { RequireLogin } from '@/modules/auth/RequireLogin';
import { DirectoryErrorBoundary } from '@/modules/directory/components/DirectoryErrorBoundary';
import { SelfRecordPage } from '@/modules/directory/components/SelfRecordPage';

export default function MyRecordPage() {
  return (
    <RequireLogin>
      <DirectoryErrorBoundary title="Could not load your record">
        <SelfRecordPage />
      </DirectoryErrorBoundary>
    </RequireLogin>
  );
}
