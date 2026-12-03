import type {
  ListInput,
  ListResult,
  Resource,
  RowMap,
  WritableResource,
  WriteInput,
  WriteResult,
} from '@workspace/backend/application/referenceOperatorContracts';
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
  BackendFailureDetails,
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
const REFERENCE_PAGE_SIZE = 50;
const REFERENCE_ERROR_KINDS: Record<string, BackendFailureKind> = {
  WRITE_DISABLED: 'write_disabled',
  CONFLICT: 'conflict',
  NOT_FOUND: 'not_found',
  INVALID_INPUT: 'invalid_input',
  REFERENCE_IN_USE: 'reference_in_use',
};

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
      const data = (error as { data?: ReferenceErrorData } | null)?.data;
      const code = data?.code;
      if (code === 'FORBIDDEN') {
        throw new BackendError('forbidden', { cause: error, details: readRevisionDetails(data) });
      }
      if (code === 'UNAUTHORIZED') {
        throw new BackendError('unauthenticated', {
          cause: error,
          details: readRevisionDetails(data),
        });
      }
      if (typeof code === 'string') {
        const kind = REFERENCE_ERROR_KINDS[code];
        if (kind !== undefined) {
          throw new BackendError(kind, { cause: error, details: readRevisionDetails(data) });
        }
      }
      throw new BackendError('function_error', { cause: error });
    }
  }

  // Bounded reads return a complete array from Convex; the port always sees a Page.
  async function listBounded<T>(
    read: () => Promise<T[]>
  ): Promise<{ items: T[]; nextCursor: null }> {
    return { items: await call(read), nextCursor: null };
  }

  async function listAgeGroups(sessionId: string) {
    return await listBounded(() =>
      client.query(api.ageGroups.list, { sessionId: sessionId as SessionId })
    );
  }

  async function getAgeGroup(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.ageGroups.show, { sessionId: sessionId as SessionId, code: id })
    );
  }

  async function writeAgeGroup(sessionId: string, input: WriteInput<'age-groups'>) {
    if (input.operation === 'create') {
      return await client.mutation(api.ageGroups.create, {
        sessionId: sessionId as SessionId,
        code: input.id,
        reviewLabel: input.value.reviewLabel,
        applicationDescriptionOverride: input.value.applicationDescriptionOverride,
      });
    }
    if (input.operation === 'update') {
      return await client.mutation(api.ageGroups.update, {
        sessionId: sessionId as SessionId,
        code: input.id,
        expectedRevision: input.expectedRevision,
        reviewLabel: input.value.reviewLabel,
        applicationDescriptionOverride: input.value.applicationDescriptionOverride,
      });
    }
    return await client.mutation(api.ageGroups.deleteAgeGroup, {
      sessionId: sessionId as SessionId,
      code: input.id,
      expectedRevision: input.expectedRevision,
    });
  }

  async function listDirectoryLabels(sessionId: string) {
    return await listBounded(() =>
      client.query(api.system.users.listDirectoryLabels, { sessionId: sessionId as SessionId })
    );
  }

  async function getDirectoryLabel(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.system.users.getDirectoryLabel, {
        sessionId: sessionId as SessionId,
        key: id,
      })
    );
  }

  async function writeDirectoryLabel(sessionId: string, input: WriteInput<'directory-labels'>) {
    if (input.operation === 'create') {
      return await client.mutation(api.system.users.createDirectoryLabel, {
        sessionId: sessionId as SessionId,
        key: input.id,
        label: input.value.label,
      });
    }
    if (input.operation === 'update') {
      return await client.mutation(api.system.users.updateDirectoryLabel, {
        sessionId: sessionId as SessionId,
        key: input.id,
        expectedRevision: input.expectedRevision,
        label: requireUpdateField(input.value.label),
      });
    }
    return await client.mutation(api.system.users.deleteDirectoryLabel, {
      sessionId: sessionId as SessionId,
      key: input.id,
      expectedRevision: input.expectedRevision,
    });
  }

  async function listAnonymousNameWords(
    sessionId: string,
    input: ListInput<'anonymous-name-words'>
  ) {
    const page = await client.query(api.anonymousNameWords.list, {
      sessionId: sessionId as SessionId,
      paginationOpts: { numItems: REFERENCE_PAGE_SIZE, cursor: input.cursor },
    });
    return { items: page.items, nextCursor: page.nextCursor };
  }

  async function getAnonymousWord(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.anonymousNameWords.show, { sessionId: sessionId as SessionId, key: id })
    );
  }

  async function writeAnonymousWord(sessionId: string, input: WriteInput<'anonymous-name-words'>) {
    switch (input.operation) {
      case 'create':
        return await client.mutation(api.anonymousNameWords.create, {
          sessionId: sessionId as SessionId,
          key: input.id,
          word: input.value.word,
        });
      case 'update':
        return await client.mutation(api.anonymousNameWords.update, {
          sessionId: sessionId as SessionId,
          key: input.id,
          expectedRevision: input.expectedRevision,
          word: input.value.word,
        });
      case 'delete':
        return await client.mutation(api.anonymousNameWords.deleteWord, {
          sessionId: sessionId as SessionId,
          key: input.id,
          expectedRevision: input.expectedRevision,
        });
    }
  }

  async function listSignupSettings(sessionId: string) {
    return await listBounded(() =>
      client.query(api.signupSettings.list, { sessionId: sessionId as SessionId })
    );
  }

  async function getSignupSettings(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.signupSettings.show, { sessionId: sessionId as SessionId, key: id })
    );
  }

  async function writeSignupSettings(sessionId: string, input: WriteInput<'signup-settings'>) {
    if (input.operation === 'create') {
      return await client.mutation(api.signupSettings.create, {
        sessionId: sessionId as SessionId,
        key: input.id,
        allowedMethods: input.value.allowedMethods,
      });
    }
    if (input.operation === 'update') {
      return await client.mutation(api.signupSettings.update, {
        sessionId: sessionId as SessionId,
        key: input.id,
        expectedRevision: input.expectedRevision,
        allowedMethods: requireUpdateField(input.value.allowedMethods),
      });
    }
    return await client.mutation(api.signupSettings.deleteSignupSettings, {
      sessionId: sessionId as SessionId,
      key: input.id,
      expectedRevision: input.expectedRevision,
    });
  }

  async function listProgrammeSchedules(sessionId: string) {
    return await listBounded(() =>
      client.query(api.programmeSchedule.list, { sessionId: sessionId as SessionId })
    );
  }

  async function getProgrammeSchedule(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.programmeSchedule.show, { sessionId: sessionId as SessionId, key: id })
    );
  }

  async function writeProgrammeSchedule(
    sessionId: string,
    input: WriteInput<'programme-schedule'>
  ) {
    switch (input.operation) {
      case 'create':
        return await client.mutation(api.programmeSchedule.create, {
          sessionId: sessionId as SessionId,
          key: input.id,
          url: input.value.url,
          title: input.value.title,
          description: input.value.description,
        });
      case 'update':
        return await client.mutation(api.programmeSchedule.update, {
          sessionId: sessionId as SessionId,
          key: input.id,
          expectedRevision: input.expectedRevision,
          url: input.value.url,
          title: input.value.title,
          description: input.value.description,
        });
      case 'delete':
        return await client.mutation(api.programmeSchedule.deleteSchedule, {
          sessionId: sessionId as SessionId,
          key: input.id,
          expectedRevision: input.expectedRevision,
        });
    }
  }

  async function listAppVersions(sessionId: string) {
    return await listBounded(() =>
      client.query(api.appinfo.listVersion, { sessionId: sessionId as SessionId })
    );
  }

  async function getAppVersion(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.appinfo.getVersionForOperator, {
        sessionId: sessionId as SessionId,
        id,
      })
    );
  }

  async function writeAppVersion(sessionId: string, input: WriteInput<'app-version'>) {
    if (input.operation === 'create') {
      return await client.mutation(api.appinfo.createVersion, {
        sessionId: sessionId as SessionId,
        id: input.id,
        version: input.value.version,
      });
    }
    if (input.operation === 'update') {
      return await client.mutation(api.appinfo.updateVersion, {
        sessionId: sessionId as SessionId,
        id: input.id,
        expectedRevision: input.expectedRevision,
        version: requireUpdateField(input.value.version),
      });
    }
    return await client.mutation(api.appinfo.deleteVersion, {
      sessionId: sessionId as SessionId,
      id: input.id,
      expectedRevision: input.expectedRevision,
    });
  }

  async function listCandidates(sessionId: string, input: ListInput<'programme-candidates'>) {
    const page = await client.query(api.programmeAdministration.listCandidates, {
      sessionId: sessionId as SessionId,
      batchYear: input.batchYear,
      paginationOpts: { numItems: REFERENCE_PAGE_SIZE, cursor: input.cursor },
    });
    return { items: page.items, nextCursor: page.nextCursor };
  }

  async function getCandidate(sessionId: string, id: string) {
    return await client.query(api.programmeAdministration.getCandidate, {
      sessionId: sessionId as SessionId,
      id,
    });
  }

  async function writeCandidate(sessionId: string, input: WriteInput<'programme-candidates'>) {
    switch (input.operation) {
      case 'create':
        return await client.mutation(api.programmeAdministration.createCandidate, {
          sessionId: sessionId as SessionId,
          candidateId: input.id,
          fullName: input.value.fullName,
          birthYear: input.value.birthYear,
        });
      case 'update':
        return await client.mutation(api.programmeAdministration.updateCandidate, {
          sessionId: sessionId as SessionId,
          candidateId: input.id,
          expectedRevision: input.expectedRevision,
          fullName: input.value.fullName,
          birthYear: input.value.birthYear,
        });
      case 'delete':
        return await client.mutation(api.programmeAdministration.deleteCandidate, {
          sessionId: sessionId as SessionId,
          candidateId: input.id,
          expectedRevision: input.expectedRevision,
        });
    }
  }

  async function listQuestionBanks(sessionId: string, input: ListInput<'review-questions'>) {
    const page = await client.query(api.reviewQuestionBanks.list, {
      sessionId: sessionId as SessionId,
      paginationOpts: { numItems: REFERENCE_PAGE_SIZE, cursor: input.cursor },
      drafts: input.drafts,
    });
    return { items: page.items, nextCursor: page.nextCursor };
  }

  async function getQuestionBank(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.reviewQuestionBanks.show, { sessionId: sessionId as SessionId, id })
    );
  }

  async function writeQuestionBank(sessionId: string, input: WriteInput<'review-questions'>) {
    const handlers = {
      create: () =>
        client.mutation(api.reviewQuestionBanks.create, {
          sessionId: sessionId as SessionId,
          id: input.id,
          content: (input as { operation: 'create'; value: unknown }).value as never,
        }),
      update: () =>
        client.mutation(api.reviewQuestionBanks.update, {
          sessionId: sessionId as SessionId,
          id: input.id,
          expectedRevision: (input as { expectedRevision: number }).expectedRevision,
          content: (input as { operation: 'update'; value: unknown }).value as never,
        }),
      delete: () =>
        client.mutation(api.reviewQuestionBanks.deleteBank, {
          sessionId: sessionId as SessionId,
          id: input.id,
          expectedRevision: (input as { expectedRevision: number }).expectedRevision,
        }),
      publish: () =>
        client.mutation(api.reviewQuestionBanks.publish, {
          sessionId: sessionId as SessionId,
          id: input.id,
          expectedRevision: (input as { expectedRevision: number }).expectedRevision,
        }),
    };
    return await handlers[input.operation]();
  }

  async function listProgrammeContent(sessionId: string, input: ListInput<'programme-content'>) {
    const page = await client.query(api.programmeApplicationContent.list, {
      sessionId: sessionId as SessionId,
      paginationOpts: { numItems: REFERENCE_PAGE_SIZE, cursor: input.cursor },
      drafts: input.drafts,
    });
    return { items: page.items, nextCursor: page.nextCursor };
  }

  async function getProgrammeContent(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.programmeApplicationContent.show, {
        sessionId: sessionId as SessionId,
        id,
      })
    );
  }

  async function writeProgrammeContent(sessionId: string, input: WriteInput<'programme-content'>) {
    const handlers = {
      create: () =>
        client.mutation(api.programmeApplicationContent.create, {
          sessionId: sessionId as SessionId,
          id: input.id,
          content: (input as { operation: 'create'; value: unknown }).value as never,
        }),
      update: () =>
        client.mutation(api.programmeApplicationContent.update, {
          sessionId: sessionId as SessionId,
          id: input.id,
          expectedRevision: (input as { expectedRevision: number }).expectedRevision,
          content: (input as { operation: 'update'; value: unknown }).value as never,
        }),
      delete: () =>
        client.mutation(api.programmeApplicationContent.deleteContent, {
          sessionId: sessionId as SessionId,
          id: input.id,
          expectedRevision: (input as { expectedRevision: number }).expectedRevision,
        }),
      publish: () =>
        client.mutation(api.programmeApplicationContent.publish, {
          sessionId: sessionId as SessionId,
          id: input.id,
          expectedRevision: (input as { expectedRevision: number }).expectedRevision,
        }),
    };
    return await handlers[input.operation]();
  }

  async function listRotationsForOperator(sessionId: string, input: ListInput<'rotations'>) {
    const page = await client.query(api.rotations.listForOperator, {
      sessionId: sessionId as SessionId,
      paginationOpts: { numItems: REFERENCE_PAGE_SIZE, cursor: input.cursor },
      year: input.year,
    });
    return { items: page.items, nextCursor: page.nextCursor };
  }

  async function getRotationForOperator(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.rotations.getForOperator, { sessionId: sessionId as SessionId, id })
    );
  }

  async function listInvitesForOperator(sessionId: string, input: ListInput<'invites'>) {
    const page = await client.query(api.system.invites.listForOperator, {
      sessionId: sessionId as SessionId,
      paginationOpts: { numItems: REFERENCE_PAGE_SIZE, cursor: input.cursor },
    });
    return { items: page.items, nextCursor: page.nextCursor };
  }

  async function getInviteForOperator(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.system.invites.getForOperator, { sessionId: sessionId as SessionId, id })
    );
  }

  async function listContracts(sessionId: string) {
    return await listBounded(() =>
      client.query(api.referenceContracts.list, { sessionId: sessionId as SessionId })
    );
  }

  async function getContract(sessionId: string, id: string) {
    return await call(() =>
      client.query(api.referenceContracts.show, { sessionId: sessionId as SessionId, id })
    );
  }

  async function listReferenceFor(
    sessionId: string,
    resource: Resource,
    input: ListInput<Resource>
  ): Promise<ListResult<Resource>> {
    const handlers: Record<Resource, () => Promise<unknown>> = {
      'programme-candidates': () =>
        call(() => listCandidates(sessionId, input as ListInput<'programme-candidates'>)),
      'age-groups': () => call(() => listAgeGroups(sessionId)),
      'directory-labels': () => call(() => listDirectoryLabels(sessionId)),
      'anonymous-name-words': () =>
        call(() => listAnonymousNameWords(sessionId, input as ListInput<'anonymous-name-words'>)),
      'review-questions': () =>
        call(() => listQuestionBanks(sessionId, input as ListInput<'review-questions'>)),
      'signup-settings': () => call(() => listSignupSettings(sessionId)),
      'programme-schedule': () => call(() => listProgrammeSchedules(sessionId)),
      'programme-content': () =>
        call(() => listProgrammeContent(sessionId, input as ListInput<'programme-content'>)),
      'app-version': () => call(() => listAppVersions(sessionId)),
      rotations: () =>
        call(() => listRotationsForOperator(sessionId, input as ListInput<'rotations'>)),
      invites: () => call(() => listInvitesForOperator(sessionId, input as ListInput<'invites'>)),
      'reference-contracts': () => call(() => listContracts(sessionId)),
    };
    return (await handlers[resource]()) as ListResult<Resource>;
  }

  async function getReferenceFor(
    sessionId: string,
    resource: Resource,
    id: string
  ): Promise<RowMap[Resource] | null> {
    const handlers: Record<Resource, () => Promise<unknown>> = {
      'programme-candidates': () => call(() => getCandidate(sessionId, id)),
      'age-groups': () => call(() => getAgeGroup(sessionId, id)),
      'directory-labels': () => call(() => getDirectoryLabel(sessionId, id)),
      'anonymous-name-words': () => call(() => getAnonymousWord(sessionId, id)),
      'review-questions': () => call(() => getQuestionBank(sessionId, id)),
      'signup-settings': () => call(() => getSignupSettings(sessionId, id)),
      'programme-schedule': () => call(() => getProgrammeSchedule(sessionId, id)),
      'programme-content': () => call(() => getProgrammeContent(sessionId, id)),
      'app-version': () => call(() => getAppVersion(sessionId, id)),
      rotations: () => call(() => getRotationForOperator(sessionId, id)),
      invites: () => call(() => getInviteForOperator(sessionId, id)),
      'reference-contracts': () => call(() => getContract(sessionId, id)),
    };
    return (await handlers[resource]()) as RowMap[Resource] | null;
  }

  async function writeReferenceFor(
    sessionId: string,
    resource: WritableResource,
    input: WriteInput<WritableResource>
  ): Promise<WriteResult<WritableResource>> {
    const handlers: Record<WritableResource, () => Promise<unknown>> = {
      'programme-candidates': () =>
        call(() => writeCandidate(sessionId, input as WriteInput<'programme-candidates'>)),
      'age-groups': () => call(() => writeAgeGroup(sessionId, input as WriteInput<'age-groups'>)),
      'directory-labels': () =>
        call(() => writeDirectoryLabel(sessionId, input as WriteInput<'directory-labels'>)),
      'anonymous-name-words': () =>
        call(() => writeAnonymousWord(sessionId, input as WriteInput<'anonymous-name-words'>)),
      'review-questions': () =>
        call(() => writeQuestionBank(sessionId, input as WriteInput<'review-questions'>)),
      'signup-settings': () =>
        call(() => writeSignupSettings(sessionId, input as WriteInput<'signup-settings'>)),
      'programme-schedule': () =>
        call(() => writeProgrammeSchedule(sessionId, input as WriteInput<'programme-schedule'>)),
      'programme-content': () =>
        call(() => writeProgrammeContent(sessionId, input as WriteInput<'programme-content'>)),
      'app-version': () =>
        call(() => writeAppVersion(sessionId, input as WriteInput<'app-version'>)),
    };
    return (await handlers[resource]()) as WriteResult<WritableResource>;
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

    // The per-resource helpers branch exhaustively; these casts adapt them to the generic port.
    listReference: listReferenceFor as JcepBackend['listReference'],
    getReference: getReferenceFor as JcepBackend['getReference'],
    writeReference: writeReferenceFor as JcepBackend['writeReference'],
  };
}

/** The typed error body a failed Convex function returns. */
interface ReferenceErrorData {
  code?: unknown;
  expectedRevision?: unknown;
  currentRevision?: unknown;
}

/** Copies only finite integer revisions; nothing else from the server body crosses this seam. */
// fallow-ignore-next-line complexity
function readRevisionDetails(
  data: ReferenceErrorData | undefined
): BackendFailureDetails | undefined {
  const expected = finiteRevision(data?.expectedRevision);
  const current = finiteRevision(data?.currentRevision);
  if (expected === undefined && current === undefined) return undefined;
  return {
    ...(expected === undefined ? {} : { expectedRevision: expected }),
    ...(current === undefined ? {} : { currentRevision: current }),
  };
}

function finiteRevision(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
}

/**
 * A field the Convex update mutation requires. An absent field is a wrong payload, never a default:
 * `allowedMethods: []` would silently disable signup, `label: ''` would blank a visible label.
 */
function requireUpdateField<T>(value: T | undefined): T {
  if (value === undefined) throw new BackendError('invalid_input');
  return value;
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
