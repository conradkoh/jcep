'use client';

import { BATCH_NAMESPACE } from '@workspace/backend/application/directory/tags';
import { api } from '@workspace/backend/convex/_generated/api';
import { useSessionQuery } from 'convex-helpers/react/sessions';

/** Active `jcep_batch` values, newest first. `undefined` while the query loads. */
export function useTagValues() {
  const values = useSessionQuery(api.directory.tags.listTagValues, {
    namespace: BATCH_NAMESPACE,
  });
  return { values, isLoading: values === undefined };
}
