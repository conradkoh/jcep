'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import { useSessionAction } from 'convex-helpers/react/sessions';
import { useCallback, useState } from 'react';

import type { BackfillReport } from '../types';

export interface BackfillReportState {
  report: BackfillReport | null;
  isRunning: boolean;
  error: string | null;
  run: () => Promise<void>;
}

/**
 * Runs the public report action. The action reads only; a failure keeps the last report and
 * shows the message, so `Run report` doubles as the retry.
 */
export function useBackfillReport(): BackfillReportState {
  const runReport = useSessionAction(api.directory.backfill.getBackfillReport);
  const [report, setReport] = useState<BackfillReport | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async () => {
    setIsRunning(true);
    setError(null);
    try {
      setReport(await runReport({}));
    } catch {
      setError('The report did not run. Try again.');
    } finally {
      setIsRunning(false);
    }
  }, [runReport]);

  return { report, isRunning, error, run };
}
