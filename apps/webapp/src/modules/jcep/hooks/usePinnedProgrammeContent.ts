'use client';

import type { ProgrammeApplicationCopy } from '@workspace/backend/application/referenceOperatorContracts';
import { api } from '@workspace/backend/convex/_generated/api';
import { useQuery } from 'convex/react';
import { useState } from 'react';

/** A published revision together with the generation the applicant saw. */
export type PublishedProgrammeContent = ProgrammeApplicationCopy & { generation: number };

export interface PinnedProgrammeContentState {
  /** The revision captured when the form first rendered; `null` until the query is ready. */
  pinned: PublishedProgrammeContent | null;
  published: ProgrammeApplicationCopy | null;
  /** True only when the backend reports that the published revision is unavailable. */
  isUnavailable: boolean;
}

type LatestPublished =
  | { ready: true; value: PublishedProgrammeContent }
  | { ready: false; code: 'NOT_FOUND' }
  | undefined;

function pinnedFrom(
  pinned: PublishedProgrammeContent | null,
  latest: LatestPublished
): PublishedProgrammeContent | null {
  return pinned === null && latest?.ready === true ? latest.value : pinned;
}

function toPinnedState(
  pinned: PublishedProgrammeContent | null,
  latest: LatestPublished
): PinnedProgrammeContentState {
  return { pinned, published: pinned, isUnavailable: latest?.ready === false };
}

/**
 * Pins the programme-content generation the applicant first renders. The query keeps reading that
 * generation, so a publish between wizard start and submit cannot change what the applicant sees or
 * what the submission records. Adjusting state during render (React's derived-state pattern) avoids
 * an effect and still re-renders before paint, so switching the query argument never flashes a
 * skeleton.
 */
export function usePinnedProgrammeContent(): PinnedProgrammeContentState {
  const [pinned, setPinned] = useState<PublishedProgrammeContent | null>(null);
  const latest = useQuery(api.programmeApplicationContent.getPublished, {
    generation: pinned?.generation,
  });
  const next = pinnedFrom(pinned, latest);
  if (next !== pinned) {
    setPinned(next);
  }
  return toPinnedState(pinned, latest);
}
