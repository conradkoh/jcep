import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { ConvexHttpClient } from 'convex/browser';
import type { SessionId } from 'convex-helpers/server/sessions';

import { BackendError } from '../ports/JcepBackend';
import type {
  AgeGroup,
  ApplicationRecord,
  ApplicationRow,
  AuthState,
  BackendFailureKind,
  JcepBackend,
  VerifyLoginCodeResult,
} from '../ports/JcepBackend';

const DEFAULT_TIMEOUT_MS = 15_000;
const UDF_FAILED_STATUS = 560;
const VERIFY_REASONS = [
  'invalid_code',
  'code_expired',
  'rate_limited',
  'user_not_found',
  'feature_disabled',
] as const;
const UNAUTHENTICATED_REASONS = [
  'session_not_found',
  'session_deauthorized',
  'user_not_found',
] as const;

/** The fields the adapter reads from an application document, before projection. */
interface ApplicationSource {
  _id: string;
  submittedAt: number;
  submissionYear: number;
  fullName: string;
  ageGroupChoice1: AgeGroup;
  ageGroupChoice2: AgeGroup | null;
  archivedAt?: number | null;
  contactNumber: string;
  reasonForChoice1: string;
  reasonForChoice2: string | null;
  acknowledgedMottoAndPledge: boolean;
  archivedBy?: string | null;
  userId?: string | null;
}

/**
 * The only `JcepBackend` implementation. It talks to one deployment URL with a guarded fetch:
 * transport errors, HTTP 503-style failures and timeouts become `unreachable`; typed Convex error
 * codes become `forbidden` or `unauthenticated`; everything else is `function_error`.
 * Results are projected so no user document, recovery code or contact detail leaves the adapter.
 */
export function createConvexBackend(options: {
  url: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): JcepBackend {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const baseFetch = options.fetch ?? globalThis.fetch;

  const guardedFetch: typeof fetch = async (input, init) => {
    let response: Response;
    try {
      response = await baseFetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (cause) {
      throw new BackendError('unreachable', { cause });
    }
    // 560 is a Convex function failure and carries a typed body; anything else is transport.
    if (!response.ok && response.status !== UDF_FAILED_STATUS) {
      throw new BackendError('unreachable');
    }
    return response;
  };

  const client = new ConvexHttpClient(options.url, { logger: false, fetch: guardedFetch });

  // fallow-ignore-next-line complexity
  async function call<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof BackendError) throw error;
      const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
      const kind: BackendFailureKind =
        code === 'FORBIDDEN'
          ? 'forbidden'
          : code === 'UNAUTHORIZED'
            ? 'unauthenticated'
            : 'function_error';
      throw new BackendError(kind, { cause: error });
    }
  }

  return {
    getState: (sessionId) =>
      call(async (): Promise<AuthState> => {
        const state = await client.query(api.auth.getState, {
          sessionId: sessionId as SessionId,
        });
        if (state.state !== 'authenticated') {
          return { state: 'unauthenticated', reason: unauthenticatedReason(state.reason) };
        }
        return {
          state: 'authenticated',
          name: state.user.name,
          accessLevel: state.accessLevel,
          authMethod: state.authMethod ?? null,
          permissions: [...state.permissions],
        };
      }),

    verifyLoginCode: (input) =>
      // fallow-ignore-next-line complexity
      call(async (): Promise<VerifyLoginCodeResult> => {
        const result = await client.mutation(api.auth.verifyLoginCode, {
          code: input.code,
          sessionId: input.sessionId as SessionId,
        });
        if (result.success) {
          const name = result.user?.name;
          if (name === undefined) throw new BackendError('function_error');
          return { success: true, name };
        }
        const reason = VERIFY_REASONS.find((candidate) => candidate === result.reason);
        if (reason === undefined) throw new BackendError('function_error');
        const retryAfter =
          'retryAfter' in result && typeof result.retryAfter === 'number'
            ? result.retryAfter
            : undefined;
        return retryAfter === undefined
          ? { success: false, reason }
          : { success: false, reason, retryAfterSeconds: retryAfter };
      }),

    logout: (sessionId) =>
      call(async () => {
        await client.mutation(api.auth.logout, { sessionId: sessionId as SessionId });
      }),

    listApplications: (sessionId, includeArchived) =>
      call(async () => {
        const result = await client.query(api.jcepApplications.listApplications, {
          sessionId: sessionId as SessionId,
          includeArchived,
        });
        const groupedByYear: Record<number, ApplicationRow[]> = {};
        for (const year of result.years) {
          groupedByYear[year] = (result.groupedByYear[year] ?? []).map(toApplicationRow);
        }
        return { groupedByYear, years: [...result.years], totalCount: result.totalCount };
      }),

    getApplication: (sessionId, applicationId) =>
      call(async (): Promise<ApplicationRecord | null> => {
        const record = await client.query(api.jcepApplications.getApplication, {
          sessionId: sessionId as SessionId,
          applicationId: applicationId as Id<'jcepApplications'>,
        });
        return record === null ? null : toApplicationRecord(record);
      }),

    getApplicationsCountByYear: (sessionId) =>
      call(async () => {
        const result = await client.query(api.jcepApplications.getApplicationsCountByYear, {
          sessionId: sessionId as SessionId,
        });
        const countByYear: Record<number, number> = {};
        for (const year of result.years) countByYear[year] = result.countByYear[year] ?? 0;
        return { countByYear, years: [...result.years], totalCount: result.totalCount };
      }),

    archiveApplication: (sessionId, applicationId) =>
      call(async () => {
        await client.mutation(api.jcepApplications.archiveApplication, {
          sessionId: sessionId as SessionId,
          applicationId: applicationId as Id<'jcepApplications'>,
        });
      }),

    unarchiveApplication: (sessionId, applicationId) =>
      call(async () => {
        await client.mutation(api.jcepApplications.unarchiveApplication, {
          sessionId: sessionId as SessionId,
          applicationId: applicationId as Id<'jcepApplications'>,
        });
      }),
  };
}

function unauthenticatedReason(
  reason: string
): 'session_not_found' | 'session_deauthorized' | 'user_not_found' {
  const known = UNAUTHENTICATED_REASONS.find((candidate) => candidate === reason);
  if (known === undefined) throw new BackendError('function_error');
  return known;
}

function toApplicationRow(record: ApplicationSource): ApplicationRow {
  return {
    _id: record._id,
    submittedAt: record.submittedAt,
    submissionYear: record.submissionYear,
    fullName: record.fullName,
    ageGroupChoice1: record.ageGroupChoice1,
    ageGroupChoice2: record.ageGroupChoice2 ?? null,
    archivedAt: record.archivedAt ?? null,
  };
}

function toApplicationRecord(record: ApplicationSource): ApplicationRecord {
  return {
    ...toApplicationRow(record),
    contactNumber: record.contactNumber,
    reasonForChoice1: record.reasonForChoice1,
    reasonForChoice2: record.reasonForChoice2 ?? null,
    acknowledgedMottoAndPledge: record.acknowledgedMottoAndPledge,
    archivedBy: record.archivedBy ?? null,
    userId: record.userId ?? null,
  };
}
