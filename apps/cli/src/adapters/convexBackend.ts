// fallow-ignore-file code-duplication
import type {
  ContactRole,
  ContactStage,
  ContactStatus,
} from '@workspace/backend/application/directory/contract';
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
  ContactDetail,
  ContactDuplicate,
  ContactRow,
  JcepBackend,
  ReviewFormRow,
  ReviewFormStatus,
  RotationParticipantRow,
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
/** Directory pages are bounded the same way as reference pages. */
const CONTACT_PAGE_SIZE = 50;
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
  /** The read-only contact projection an application row carries. */
  contact?: { memberId: string } | null;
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
          fullName: input.value.fullName,
          birthYear: input.value.birthYear,
          batchYears: input.value.batchYears,
        });
      case 'update':
        return await client.mutation(api.programmeAdministration.updateCandidate, {
          sessionId: sessionId as SessionId,
          id: input.id,
          expectedRevision: input.expectedRevision,
          fullName: input.value.fullName,
          birthYear: input.value.birthYear,
          batchYears: input.value.batchYears,
        });
      case 'delete':
        return await client.mutation(api.programmeAdministration.deleteCandidate, {
          sessionId: sessionId as SessionId,
          id: input.id,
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
      'review-questions': () =>
        call(() => listQuestionBanks(sessionId, input as ListInput<'review-questions'>)),
      'programme-schedule': () => call(() => listProgrammeSchedules(sessionId)),
      'programme-content': () =>
        call(() => listProgrammeContent(sessionId, input as ListInput<'programme-content'>)),
      rotations: () =>
        call(() => listRotationsForOperator(sessionId, input as ListInput<'rotations'>)),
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
      'review-questions': () => call(() => getQuestionBank(sessionId, id)),
      'programme-schedule': () => call(() => getProgrammeSchedule(sessionId, id)),
      'programme-content': () => call(() => getProgrammeContent(sessionId, id)),
      rotations: () => call(() => getRotationForOperator(sessionId, id)),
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
      'review-questions': () =>
        call(() => writeQuestionBank(sessionId, input as WriteInput<'review-questions'>)),
      'programme-schedule': () =>
        call(() => writeProgrammeSchedule(sessionId, input as WriteInput<'programme-schedule'>)),
      'programme-content': () =>
        call(() => writeProgrammeContent(sessionId, input as WriteInput<'programme-content'>)),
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

    createRotation: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.rotations.createRotation, {
          sessionId: sessionId as SessionId,
          rotationYear: input.year,
          rotationQuarter: input.slot,
          evaluationDate: input.evaluationDate,
          label: input.label,
        });
        return { rotationId: String(result.rotationId) };
      }),

    updateRotation: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.rotations.updateForOperator, {
          sessionId: sessionId as SessionId,
          rotationId: input.rotationId,
          evaluationDate: input.evaluationDate,
          label: input.label,
        });
        return { rotationId: String(result.rotationId) };
      }),

    deleteRotation: (sessionId, rotationId) =>
      call(async () => {
        await client.mutation(api.rotations.deleteRotation, {
          sessionId: sessionId as SessionId,
          rotationId: rotationId as Id<'rotations'>,
        });
      }),

    listRotationParticipants: (sessionId, rotationId) =>
      call(async () => {
        const rows = await client.query(api.rotations.listParticipantsForOperator, {
          sessionId: sessionId as SessionId,
          id: rotationId,
        });
        return rows === null ? null : rows.map(toRotationParticipantRow);
      }),

    addRotationParticipant: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.rotations.addParticipant, {
          sessionId: sessionId as SessionId,
          rotationId: input.rotationId as Id<'rotations'>,
          applicationId: input.applicationId as Id<'jcepApplications'>,
          ageGroup: input.ageGroup,
        });
        return { participantId: String(result.participantId) };
      }),

    removeRotationParticipant: (sessionId, participantId) =>
      call(async () => {
        await client.mutation(api.rotations.removeParticipant, {
          sessionId: sessionId as SessionId,
          participantId: participantId as Id<'rotationParticipants'>,
        });
      }),

    assignRotationParticipant: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.rotations.setApplicantAssignment, {
          sessionId: sessionId as SessionId,
          applicationId: input.applicationId as Id<'jcepApplications'>,
          rotationId: input.rotationId as Id<'rotations'>,
          ageGroup: input.ageGroup,
        });
        return { participantId: optionalId(result.participantId) };
      }),

    setRotationParticipantAgeGroup: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.rotations.setRotationParticipantAgeGroup, {
          sessionId: sessionId as SessionId,
          rotationId: input.rotationId as Id<'rotations'>,
          applicationId: input.applicationId as Id<'jcepApplications'>,
          ageGroup: input.ageGroup,
        });
        return { participantId: optionalId(result.participantId) };
      }),

    listContacts: (sessionId, input) =>
      call(async () => {
        const page = await client.query(api.directory.contacts.listContacts, {
          sessionId: sessionId as SessionId,
          search: input.search,
          filters: { stage: input.stage, status: input.status },
          paginationOpts: { numItems: CONTACT_PAGE_SIZE, cursor: input.cursor },
        });
        return {
          items: page.items.map(toContactRow),
          nextCursor: page.nextCursor,
          truncated: page.truncated,
        };
      }),

    getContact: (sessionId, ref) =>
      call(async () => {
        const record = await client.query(api.directory.contacts.getContactRecord, {
          sessionId: sessionId as SessionId,
          contact: ref,
        });
        return record === null ? null : toContactDetail(record);
      }),

    createContact: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.directory.contacts.createContact, {
          sessionId: sessionId as SessionId,
          displayName: input.displayName,
          phone: input.phone,
          email: input.email,
          birthYear: input.birthYear,
          asCommander: input.asCommander,
        });
        return {
          contactId: String(result.contactId),
          memberId: result.memberId,
          possibleDuplicates: toDuplicates(result.possibleDuplicates),
        };
      }),

    updateContact: (sessionId, ref, patch) =>
      call(async () => {
        const result = await client.mutation(api.directory.contacts.updateContact, {
          sessionId: sessionId as SessionId,
          contact: ref,
          displayName: patch.displayName,
          phone: patch.phone,
          email: patch.email,
          birthYear: patch.birthYear,
        });
        return {
          contactId: String(result.contactId),
          memberId: result.memberId,
          possibleDuplicates: toDuplicates(result.possibleDuplicates),
        };
      }),

    archiveContact: (sessionId, ref) =>
      call(async () => {
        const result = await client.mutation(api.directory.contacts.archiveContact, {
          sessionId: sessionId as SessionId,
          contact: ref,
        });
        return { contactId: String(result.contactId), status: result.status };
      }),

    unarchiveContact: (sessionId, ref) =>
      call(async () => {
        const result = await client.mutation(api.directory.contacts.unarchiveContact, {
          sessionId: sessionId as SessionId,
          contact: ref,
        });
        return { contactId: String(result.contactId), status: result.status };
      }),

    findAccountsByEmail: (sessionId, email) =>
      call(async () => {
        const rows = await client.query(api.directory.accounts.searchAccountsForLinking, {
          sessionId: sessionId as SessionId,
          term: email,
        });
        return rows.map((row) => ({
          userId: String(row.userId),
          name: row.name,
          email: row.email,
          linkedMemberId: row.linkedMemberId,
        }));
      }),

    linkContactAccount: (sessionId, ref, userId) =>
      call(async () => {
        const result = await client.mutation(api.directory.accounts.linkAccount, {
          sessionId: sessionId as SessionId,
          contact: ref,
          userId: userId as Id<'users'>,
        });
        return { contactId: String(result.contactId), userId: String(result.userId) };
      }),

    unlinkContactAccount: (sessionId, ref) =>
      call(async () => {
        const result = await client.mutation(api.directory.accounts.unlinkAccount, {
          sessionId: sessionId as SessionId,
          contact: ref,
        });
        return { contactId: String(result.contactId) };
      }),

    addContactToRotation: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.rotations.addContactToRotation, {
          sessionId: sessionId as SessionId,
          rotationId: input.rotationId as Id<'rotations'>,
          contact: input.contact,
          ageGroup: input.ageGroup,
        });
        return { participantId: String(result.participantId) };
      }),

    listReviewForms: (sessionId, input) =>
      call(async () => {
        const page = await client.query(api.reviewForms.listForOperator, {
          sessionId: sessionId as SessionId,
          year: input.year,
          rotationNumber: input.rotationNumber,
          status: input.status,
          paginationOpts: { numItems: REFERENCE_PAGE_SIZE, cursor: input.cursor },
        });
        return { items: page.items.map(toReviewFormRow), nextCursor: page.nextCursor };
      }),

    getReviewForm: (sessionId, formId) =>
      call(async () => {
        const row = await client.query(api.reviewForms.getForOperator, {
          sessionId: sessionId as SessionId,
          id: formId,
        });
        return row === null ? null : toReviewFormRow(row);
      }),

    createReviewForm: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.reviewForms.createForOperator, {
          sessionId: sessionId as SessionId,
          participantId: input.participantId,
          buddyContact: input.buddyContact,
        });
        return { formId: String(result.formId) };
      }),

    updateReviewForm: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.reviewForms.updateParticularsForOperator, {
          sessionId: sessionId as SessionId,
          formId: input.formId,
          evaluationDate: input.evaluationDate,
          buddyName: input.buddyName,
          juniorCommanderName: input.juniorCommanderName,
          ageGroup: input.ageGroup,
        });
        return { formId: String(result.formId) };
      }),

    linkReviewForm: (sessionId, input) =>
      call(async () => {
        const result = await client.mutation(api.rotations.linkReviewFormToParticipant, {
          sessionId: sessionId as SessionId,
          formId: input.formId as Id<'reviewForms'>,
          participantId: input.participantId as Id<'rotationParticipants'>,
        });
        return { formId: String(result.formId), participantId: String(result.participantId) };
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

function unauthenticatedReason(
  reason: string
): 'session_not_found' | 'session_deauthorized' | 'user_not_found' {
  const known = UNAUTHENTICATED_REASONS.find((candidate) => candidate === reason);
  if (known === undefined) throw new BackendError('function_error');
  return known;
}

// fallow-ignore-next-line complexity
function toApplicationRow(record: ApplicationSource): ApplicationRow {
  return {
    _id: record._id,
    submittedAt: record.submittedAt,
    submissionYear: record.submissionYear,
    fullName: record.fullName,
    ageGroupChoice1: record.ageGroupChoice1,
    ageGroupChoice2: record.ageGroupChoice2 ?? null,
    archivedAt: record.archivedAt ?? null,
    memberId: record.contact?.memberId ?? null,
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

/** Explicit projection of a roster row. Contact details and any extra server fields are dropped. */
function toRotationParticipantRow(row: {
  id: string;
  applicationId: string | null;
  contactId: string | null;
  memberId: string | null;
  fullName: string;
  ageGroup: AgeGroup;
}): RotationParticipantRow {
  return {
    id: row.id,
    applicationId: row.applicationId,
    contactId: row.contactId,
    memberId: row.memberId,
    fullName: row.fullName,
    ageGroup: row.ageGroup,
  };
}

/** Directory list rows carry the masked phone only; the full phone and email never cross this seam. */
function toContactRow(row: {
  contactId: string;
  memberId: string;
  displayName: string;
  stage: ContactStage;
  status: ContactStatus;
  phoneLast4: string | null;
  hasAccount: boolean;
}): ContactRow {
  return {
    contactId: String(row.contactId),
    memberId: row.memberId,
    displayName: row.displayName,
    stage: row.stage,
    status: row.status,
    phoneLast4: row.phoneLast4 ?? null,
    hasAccount: row.hasAccount,
  };
}

/** The person record keeps the identity, role, account and candidate facts a `show` prints. */
// fallow-ignore-next-line complexity
function toContactDetail(record: {
  contactId: string;
  memberId: string;
  displayName: string;
  // fallow-ignore-next-line code-duplication
  phoneDisplay: string | null;
  email: string | null;
  birthYear: number | null;
  stage: ContactStage;
  status: ContactStatus;
  mergedIntoMemberId: string | null;
  roles: { role: ContactRole; startedAt: number; endedAt: number | null; source: string }[];
  account: { name: string; email: string | null } | null;
  candidate: { candidateId: string; deleted: boolean } | null;
}): ContactDetail {
  return {
    contactId: String(record.contactId),
    memberId: record.memberId,
    displayName: record.displayName,
    phone: record.phoneDisplay ?? null,
    email: record.email ?? null,
    birthYear: record.birthYear ?? null,
    stage: record.stage,
    status: record.status,
    mergedIntoMemberId: record.mergedIntoMemberId ?? null,
    roles: record.roles.map((role) => ({
      role: role.role,
      startedAt: role.startedAt,
      endedAt: role.endedAt ?? null,
      source: role.source,
    })),
    account:
      record.account === null
        ? null
        : { name: record.account.name, email: record.account.email ?? null },
    candidate:
      record.candidate === null
        ? null
        : { candidateId: record.candidate.candidateId, deleted: record.candidate.deleted },
  };
}

function toDuplicates(
  rows: readonly { memberId: string; reasons: string[] }[]
): ContactDuplicate[] {
  return rows.map((row) => ({ memberId: row.memberId, reasons: [...row.reasons] }));
}

/** Explicit projection of an operator review form. Access tokens and form content are dropped. */
// fallow-ignore-next-line complexity
function toReviewFormRow(row: {
  id: string;
  year: number;
  rotationNumber: number;
  rotationId: string | null;
  participantId: string | null;
  buddyName: string;
  juniorCommanderName: string;
  juniorCommanderMemberId?: string | null;
  buddyMemberId?: string | null;
  ageGroup: AgeGroup;
  evaluationDate: number;
  status: ReviewFormStatus;
}): ReviewFormRow {
  return {
    id: row.id,
    year: row.year,
    rotationNumber: row.rotationNumber,
    rotationId: row.rotationId ?? null,
    participantId: row.participantId ?? null,
    buddyName: row.buddyName,
    juniorCommanderName: row.juniorCommanderName,
    juniorCommanderMemberId: row.juniorCommanderMemberId ?? null,
    buddyMemberId: row.buddyMemberId ?? null,
    ageGroup: row.ageGroup,
    evaluationDate: row.evaluationDate,
    status: row.status,
  };
}

function optionalId(value: string | null | undefined): string | null {
  return value === null || value === undefined ? null : String(value);
}
