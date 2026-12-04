'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useEffect, useRef } from 'react';

import type { Rotation } from '@/modules/rotations/types';

interface UseAutoSelectCurrentRotationOptions {
  /** Allows default rotation selection on Generate when the route has no rotation filter keys. */
  enabled: boolean;
  selectedRotationId: Id<'rotations'> | null;
  rotations: Rotation[] | undefined;
  isLoading: boolean;
  currentYear: number;
  currentRotationNumber: number;
  onSelect: (rotationId: Id<'rotations'>, year: number, rotationNumber: number) => void;
}

/**
 * Auto-selects the rotation matching the current year and rotation number on first visit.
 */
// fallow-ignore-next-line complexity
export function useAutoSelectCurrentRotation({
  enabled,
  selectedRotationId,
  rotations,
  isLoading,
  currentYear,
  currentRotationNumber,
  onSelect,
}: UseAutoSelectCurrentRotationOptions) {
  const hasAutoSelected = useRef(false);

  // fallow-ignore-next-line complexity
  useEffect(() => {
    if (
      !enabled ||
      hasAutoSelected.current ||
      selectedRotationId ||
      isLoading ||
      !rotations?.length
    ) {
      return;
    }

    const currentRotation = rotations.find(
      (r) => r.rotationYear === currentYear && r.rotationQuarter === currentRotationNumber
    );
    if (currentRotation) {
      hasAutoSelected.current = true;
      onSelect(currentRotation._id, currentRotation.rotationYear, currentRotation.rotationQuarter);
    }
  }, [
    enabled,
    selectedRotationId,
    isLoading,
    rotations,
    currentYear,
    currentRotationNumber,
    onSelect,
  ]);
}
