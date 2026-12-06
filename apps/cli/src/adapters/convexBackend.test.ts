import { describe, expect, it, vi } from 'vitest';

import { createConvexBackend } from './convexBackend';
import { BackendError } from '../ports/JcepBackend';
import type { BackendFailureKind } from '../ports/JcepBackend';

const URL = 'https://unit-test-123.convex.cloud';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function success(value: unknown, logLines?: string[]): Response {
  return jsonResponse({ status: 'success', value, ...(logLines ? { logLines } : {}) });
}

function createBackend(fetchImpl: typeof fetch, timeoutMs?: number) {
  return createConvexBackend({ url: URL, fetch: fetchImpl, timeoutMs });
}

async function expectKind(promise: Promise<unknown>, kind: BackendFailureKind): Promise<void> {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(BackendError);
  expect((error as BackendError).kind).toBe(kind);
}

describe('createConvexBackend: getState projection', () => {
  it('returns only the fields the CLI needs, never the user document', async () => {
    const backend = createBackend(async () =>
      success({
        sessionId: 'sess-secret',
        state: 'authenticated',
        user: {
          name: 'Jane Tan',
          email: 'jane@example.com',
          recoveryCode: 'RECOVERY-SECRET',
        },
        accessLevel: 'system_admin',
        authMethod: 'login_code',
        permissions: ['applications:manage'],
      })
    );
    const result = await backend.getState('sess-secret');
    expect(result).toEqual({
      state: 'authenticated',
      name: 'Jane Tan',
      accessLevel: 'system_admin',
      authMethod: 'login_code',
      permissions: ['applications:manage'],
    });
    const serialised = JSON.stringify(result);
    expect(serialised).not.toContain('jane@example.com');
    expect(serialised).not.toContain('RECOVERY-SECRET');
  });

  it('maps an unauthenticated state and reason', async () => {
    const backend = createBackend(async () =>
      success({ sessionId: 'sess', state: 'unauthenticated', reason: 'session_deauthorized' })
    );
    expect(await backend.getState('sess')).toEqual({
      state: 'unauthenticated',
      reason: 'session_deauthorized',
    });
  });
});

describe('createConvexBackend: verifyLoginCode', () => {
  it('maps success to the user name', async () => {
    const backend = createBackend(async () =>
      success({ success: true, message: 'Login successful', user: { name: 'Jane Tan' } })
    );
    expect(await backend.verifyLoginCode({ code: '123456', sessionId: 'sess' })).toEqual({
      success: true,
      name: 'Jane Tan',
    });
  });

  it('maps a rate-limited failure with retryAfter', async () => {
    const backend = createBackend(async () =>
      success({ success: false, reason: 'rate_limited', message: 'later', retryAfter: 42 })
    );
    expect(await backend.verifyLoginCode({ code: '123456', sessionId: 'sess' })).toEqual({
      success: false,
      reason: 'rate_limited',
      retryAfterSeconds: 42,
    });
  });

  it('maps an invalid code without retryAfter', async () => {
    const backend = createBackend(async () =>
      success({ success: false, reason: 'invalid_code', message: 'nope' })
    );
    expect(await backend.verifyLoginCode({ code: '123456', sessionId: 'sess' })).toEqual({
      success: false,
      reason: 'invalid_code',
    });
  });
});

describe('createConvexBackend: error classification', () => {
  it('maps a FORBIDDEN ConvexError to forbidden', async () => {
    const backend = createBackend(async () =>
      jsonResponse(
        {
          status: 'error',
          errorMessage: 'Forbidden',
          errorData: { code: 'FORBIDDEN', message: 'Forbidden' },
        },
        560
      )
    );
    await expectKind(backend.getState('sess'), 'forbidden');
  });

  it('maps an UNAUTHORIZED ConvexError to unauthenticated', async () => {
    const backend = createBackend(async () =>
      jsonResponse(
        {
          status: 'error',
          errorMessage: 'Unauthorized',
          errorData: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
        },
        560
      )
    );
    await expectKind(backend.getState('sess'), 'unauthenticated');
  });

  it('maps a plain server error to function_error', async () => {
    const backend = createBackend(async () =>
      jsonResponse({ status: 'error', errorMessage: 'Not authenticated' }, 560)
    );
    await expectKind(backend.getState('sess'), 'function_error');
  });

  it('maps an HTTP 503 to unreachable', async () => {
    const backend = createBackend(async () => new Response('gateway down', { status: 503 }));
    await expectKind(backend.getState('sess'), 'unreachable');
  });

  it('maps a rejected fetch to unreachable', async () => {
    const backend = createBackend(async () => {
      throw new Error('ECONNREFUSED');
    });
    await expectKind(backend.getState('sess'), 'unreachable');
  });

  it('maps a timeout to unreachable', async () => {
    const backend = createBackend(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal?.aborted) reject(new Error('aborted'));
          signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
      10
    );
    await expectKind(backend.getState('sess'), 'unreachable');
  });
});

describe('createConvexBackend: logging', () => {
  it('never writes logLines to stdout or stderr', async () => {
    const stdout = vi.spyOn(process.stdout, 'write');
    const stderr = vi.spyOn(process.stderr, 'write');
    try {
      const backend = createBackend(async () =>
        success({ groupedByYear: {}, years: [], totalCount: 0 }, ['[LOG] leaked'])
      );
      await backend.listApplications('sess', false);
      expect(stdout).not.toHaveBeenCalled();
      expect(stderr).not.toHaveBeenCalled();
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
    }
  });
});

describe('createConvexBackend: application projections', () => {
  it('projects list rows down to the display fields', async () => {
    const backend = createBackend(async () =>
      success({
        groupedByYear: {
          2026: [
            {
              _id: 'id1',
              submittedAt: 1,
              submissionYear: 2026,
              fullName: 'Jane Tan',
              contactNumber: '+65 9000 0000',
              ageGroupChoice1: 'RK',
              reasonForChoice1: 'Reason',
              ageGroupChoice2: null,
              reasonForChoice2: null,
              acknowledgedMottoAndPledge: true,
              archivedAt: null,
              contact: { memberId: 'M00001' },
            },
          ],
        },
        years: [2026],
        totalCount: 1,
      })
    );
    const result = await backend.listApplications('sess', false);
    expect(result.groupedByYear[2026]).toEqual([
      {
        _id: 'id1',
        submittedAt: 1,
        submissionYear: 2026,
        fullName: 'Jane Tan',
        ageGroupChoice1: 'RK',
        ageGroupChoice2: null,
        archivedAt: null,
        memberId: 'M00001',
      },
    ]);
    const serialised = JSON.stringify(result);
    expect(serialised).not.toContain('contactNumber');
    expect(serialised).not.toContain('reasonForChoice1');
    expect(serialised).not.toContain('+65 9000 0000');
  });

  it('projects a single application and passes null through', async () => {
    const record = {
      _id: 'id1',
      submittedAt: 1,
      submissionYear: 2026,
      fullName: 'Jane Tan',
      contactNumber: '+65 9000 0000',
      ageGroupChoice1: 'RK',
      reasonForChoice1: 'Reason',
      ageGroupChoice2: 'DR',
      reasonForChoice2: 'Second',
      acknowledgedMottoAndPledge: true,
      archivedAt: null,
      archivedBy: null,
      userId: null,
      contact: { memberId: 'M00002' },
    };
    const backend = createBackend(async () => success(record));
    expect(await backend.getApplication('sess', 'id1')).toEqual({
      _id: 'id1',
      submittedAt: 1,
      submissionYear: 2026,
      fullName: 'Jane Tan',
      ageGroupChoice1: 'RK',
      ageGroupChoice2: 'DR',
      archivedAt: null,
      contactNumber: '+65 9000 0000',
      reasonForChoice1: 'Reason',
      reasonForChoice2: 'Second',
      acknowledgedMottoAndPledge: true,
      archivedBy: null,
      userId: null,
      memberId: 'M00002',
    });

    const empty = createBackend(async () => success(null));
    expect(await empty.getApplication('sess', 'id1')).toBeNull();
  });

  it('projects the count-by-year result', async () => {
    const backend = createBackend(async () =>
      success({ countByYear: { 2026: 2 }, years: [2026], totalCount: 2 })
    );
    expect(await backend.getApplicationsCountByYear('sess')).toEqual({
      countByYear: { 2026: 2 },
      years: [2026],
      totalCount: 2,
    });
  });
});

const SECRET_SERVER_MESSAGE = 'secret server message that must not leak';

function errorBody(code: string, extra: Record<string, unknown> = {}): Response {
  return jsonResponse(
    {
      status: 'error',
      errorMessage: SECRET_SERVER_MESSAGE,
      errorData: { code, message: SECRET_SERVER_MESSAGE, ...extra },
    },
    560
  );
}

async function captureError(promise: Promise<unknown>): Promise<BackendError> {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(BackendError);
  return error as BackendError;
}

describe('createConvexBackend: reference list and show', () => {
  it('posts the listCandidates function with a 50-row page and returns the page unchanged', async () => {
    const bodies: string[] = [];
    const backend = createBackend(async (_input, init) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return success({
        items: [{ id: 'cand-008', fullName: 'Grace Chan', birthYear: 2005, revision: 1 }],
        nextCursor: 'next-token',
      });
    });
    const result = await backend.listReference('sess', 'programme-candidates', { cursor: null });
    expect(result).toEqual({
      items: [{ id: 'cand-008', fullName: 'Grace Chan', birthYear: 2005, revision: 1 }],
      nextCursor: 'next-token',
    });
    const body = JSON.parse(bodies[0]) as { path: string; args: [Record<string, unknown>] };
    expect(body.path).toBe('programmeAdministration:listCandidates');
    expect(body.args[0]).toMatchObject({
      sessionId: 'sess',
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(body.args[0]?.batchYear).toBeUndefined();
  });

  it('derives the batch year argument and the getCandidate function', async () => {
    const bodies: string[] = [];
    const backend = createBackend(async (_input, init) => {
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
        path: string;
      };
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      if (body.path === 'programmeAdministration:listCandidates') {
        return success({
          items: [{ id: 'cand-008', fullName: 'Grace Chan', birthYear: 2005, revision: 1 }],
          nextCursor: null,
        });
      }
      return success({ id: 'cand-008', fullName: 'Grace Chan', birthYear: 2005, revision: 1 });
    });
    await backend.listReference('sess', 'programme-candidates', { cursor: 'c1', batchYear: 2027 });
    await backend.getReference('sess', 'programme-candidates', 'cand-008');

    const listBody = JSON.parse(bodies[0]) as { path: string; args: [Record<string, unknown>] };
    expect(listBody.args[0]).toMatchObject({
      sessionId: 'sess',
      batchYear: 2027,
      paginationOpts: { numItems: 50, cursor: 'c1' },
    });
    const showBody = JSON.parse(bodies[1]) as { path: string; args: [Record<string, unknown>] };
    expect(showBody.path).toBe('programmeAdministration:getCandidate');
    expect(showBody.args[0]).toEqual({ sessionId: 'sess', id: 'cand-008' });
  });
});

describe('createConvexBackend: reference writes', () => {
  it('posts create, update and delete with their exact arguments', async () => {
    const bodies: string[] = [];
    const backend = createBackend(async (_input, init) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return success({ id: 'cand-040', fullName: 'Zoe Lim', birthYear: 2008, revision: 1 });
    });

    await backend.writeReference('sess', 'programme-candidates', {
      operation: 'create',
      id: 'cand-040',
      value: { fullName: 'Zoe Lim', birthYear: 2008 },
    });
    await backend.writeReference('sess', 'programme-candidates', {
      operation: 'update',
      id: 'cand-040',
      expectedRevision: 1,
      value: { fullName: 'Zoe Lim Updated' },
    });
    await backend.writeReference('sess', 'programme-candidates', {
      operation: 'delete',
      id: 'cand-040',
      expectedRevision: 2,
    });

    const createBody = JSON.parse(bodies[0]) as { path: string; args: [Record<string, unknown>] };
    expect(createBody.path).toBe('programmeAdministration:createCandidate');
    expect(createBody.args[0]).toEqual({
      sessionId: 'sess',
      candidateId: 'cand-040',
      fullName: 'Zoe Lim',
      birthYear: 2008,
    });

    const updateBody = JSON.parse(bodies[1]) as { path: string; args: [Record<string, unknown>] };
    expect(updateBody.path).toBe('programmeAdministration:updateCandidate');
    expect(updateBody.args[0]).toEqual({
      sessionId: 'sess',
      candidateId: 'cand-040',
      expectedRevision: 1,
      fullName: 'Zoe Lim Updated',
    });

    const deleteBody = JSON.parse(bodies[2]) as { path: string; args: [Record<string, unknown>] };
    expect(deleteBody.path).toBe('programmeAdministration:deleteCandidate');
    expect(deleteBody.args[0]).toEqual({
      sessionId: 'sess',
      candidateId: 'cand-040',
      expectedRevision: 2,
    });
  });
});

describe('createConvexBackend: reference error normalization', () => {
  async function kindFor(body: Response): Promise<BackendError> {
    const backend = createBackend(async () => body);
    return await captureError(
      backend.writeReference('sess', 'programme-candidates', {
        operation: 'delete',
        id: 'cand-040',
        expectedRevision: 1,
      })
    );
  }

  it('maps WRITE_DISABLED to write_disabled', async () => {
    const error = await kindFor(errorBody('WRITE_DISABLED'));
    expect(error.kind).toBe('write_disabled');
    expect(error.message).toBe('write_disabled');
    expect(error.message).not.toContain(SECRET_SERVER_MESSAGE);
  });

  it('maps CONFLICT to conflict with only the two revisions', async () => {
    const error = await kindFor(
      errorBody('CONFLICT', { expectedRevision: 1, currentRevision: 2, other: 'ignored' })
    );
    expect(error.kind).toBe('conflict');
    expect(error.details).toEqual({ expectedRevision: 1, currentRevision: 2 });
    expect(JSON.stringify(error)).not.toContain(SECRET_SERVER_MESSAGE);
  });

  it('maps NOT_FOUND, INVALID_INPUT and an unknown code', async () => {
    expect((await kindFor(errorBody('NOT_FOUND'))).kind).toBe('not_found');
    expect((await kindFor(errorBody('INVALID_INPUT'))).kind).toBe('invalid_input');
    expect((await kindFor(errorBody('SOMETHING_ELSE'))).kind).toBe('function_error');
  });

  it('keeps FORBIDDEN and UNAUTHORIZED mappings', async () => {
    expect((await kindFor(errorBody('FORBIDDEN'))).kind).toBe('forbidden');
    expect((await kindFor(errorBody('UNAUTHORIZED'))).kind).toBe('unauthenticated');
  });

  it('ignores non-integer revision fields', async () => {
    const error = await kindFor(
      errorBody('CONFLICT', { expectedRevision: '1', currentRevision: 2.5 })
    );
    expect(error.kind).toBe('conflict');
    expect(error.details).toBeUndefined();
  });
});

describe('createConvexBackend: mutations', () => {
  it.each([
    [
      'archiveApplication',
      (backend: ReturnType<typeof createConvexBackend>) =>
        backend.archiveApplication('sess', 'id1'),
      'jcepApplications:archiveApplication',
    ],
    [
      'unarchiveApplication',
      (backend: ReturnType<typeof createConvexBackend>) =>
        backend.unarchiveApplication('sess', 'id1'),
      'jcepApplications:unarchiveApplication',
    ],
  ])('%s posts the expected function path', async (_name, invoke, expectedPath) => {
    const bodies: string[] = [];
    const backend = createBackend(async (_input, init) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return success(null);
    });
    await invoke(backend);
    expect(JSON.parse(bodies[0]).path).toBe(expectedPath);
  });
});

describe('createConvexBackend: operator roster and review forms', () => {
  interface SentCall {
    path: string;
    args: Record<string, unknown>;
  }

  /** Records each posted function and answers with the reply for that call. */
  function recording(reply: (sent: SentCall) => Response) {
    const sent: SentCall[] = [];
    const backend = createBackend(async (_input, init) => {
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
        path: string;
        args: [Record<string, unknown>];
      };
      const call: SentCall = { path: body.path, args: body.args[0] ?? {} };
      sent.push(call);
      return reply(call);
    });
    return { backend, sent };
  }

  it('createRotation maps year and slot to the Convex argument names', async () => {
    const { backend, sent } = recording(() => success({ rotationId: 'rot-1' }));
    const result = await backend.createRotation('sess', {
      year: 2030,
      slot: 2,
      evaluationDate: 5,
      label: 'Lab',
    });
    expect(result).toEqual({ rotationId: 'rot-1' });
    expect(sent[0]).toEqual({
      path: 'rotations:createRotation',
      args: {
        sessionId: 'sess',
        rotationYear: 2030,
        rotationQuarter: 2,
        evaluationDate: 5,
        label: 'Lab',
      },
    });
  });

  it('updateRotation sends a null label and projects the result to the rotation id', async () => {
    const { backend, sent } = recording(() =>
      success({ rotationId: 'rot-1', internalNote: 'not for the CLI' })
    );
    const result = await backend.updateRotation('sess', { rotationId: 'rot-1', label: null });
    expect(result).toEqual({ rotationId: 'rot-1' });
    expect(sent[0]).toEqual({
      path: 'rotations:updateForOperator',
      args: { sessionId: 'sess', rotationId: 'rot-1', label: null },
    });
  });

  it('deleteRotation posts the rotation id and returns nothing', async () => {
    const { backend, sent } = recording(() => success(null));
    await expect(backend.deleteRotation('sess', 'rot-1')).resolves.toBeUndefined();
    expect(sent[0]).toEqual({
      path: 'rotations:deleteRotation',
      args: { sessionId: 'sess', rotationId: 'rot-1' },
    });
  });

  it('listRotationParticipants passes null through for a missing rotation', async () => {
    const { backend, sent } = recording(() => success(null));
    expect(await backend.listRotationParticipants('sess', 'rot-x')).toBeNull();
    expect(sent[0]).toEqual({
      path: 'rotations:listParticipantsForOperator',
      args: { sessionId: 'sess', id: 'rot-x' },
    });
  });

  it('listRotationParticipants projects each row to the four roster fields', async () => {
    const { backend } = recording(() =>
      success([
        {
          id: 'part-1',
          applicationId: 'app-1',
          fullName: 'Ada Lim',
          ageGroup: 'RK',
          contactNumber: '90000000',
        },
      ])
    );
    expect(await backend.listRotationParticipants('sess', 'rot-1')).toEqual([
      { id: 'part-1', applicationId: 'app-1', fullName: 'Ada Lim', ageGroup: 'RK' },
    ]);
  });

  it('listRotationParticipants keeps a contact-only row application id null', async () => {
    const { backend } = recording(() =>
      success([{ id: 'part-2', applicationId: null, fullName: 'Bo Tan', ageGroup: 'DR' }])
    );
    expect(await backend.listRotationParticipants('sess', 'rot-1')).toEqual([
      { id: 'part-2', applicationId: null, fullName: 'Bo Tan', ageGroup: 'DR' },
    ]);
  });

  it.each([
    [
      'addRotationParticipant',
      (b: ReturnType<typeof createConvexBackend>) =>
        b.addRotationParticipant('sess', {
          rotationId: 'rot-1',
          applicationId: 'app-1',
          ageGroup: 'DR',
        }),
      'rotations:addParticipant',
      { sessionId: 'sess', rotationId: 'rot-1', applicationId: 'app-1', ageGroup: 'DR' },
    ],
    [
      'removeRotationParticipant',
      (b: ReturnType<typeof createConvexBackend>) => b.removeRotationParticipant('sess', 'part-1'),
      'rotations:removeParticipant',
      { sessionId: 'sess', participantId: 'part-1' },
    ],
    [
      'assignRotationParticipant',
      (b: ReturnType<typeof createConvexBackend>) =>
        b.assignRotationParticipant('sess', {
          applicationId: 'app-1',
          rotationId: 'rot-1',
          ageGroup: 'AR',
        }),
      'rotations:setApplicantAssignment',
      { sessionId: 'sess', applicationId: 'app-1', rotationId: 'rot-1', ageGroup: 'AR' },
    ],
    [
      'setRotationParticipantAgeGroup',
      (b: ReturnType<typeof createConvexBackend>) =>
        b.setRotationParticipantAgeGroup('sess', {
          rotationId: 'rot-1',
          applicationId: 'app-1',
          ageGroup: null,
        }),
      'rotations:setRotationParticipantAgeGroup',
      { sessionId: 'sess', rotationId: 'rot-1', applicationId: 'app-1', ageGroup: null },
    ],
  ])('%s posts the expected function and arguments', async (_name, invoke, path, args) => {
    const { backend, sent } = recording(() => success({ participantId: 'part-1' }));
    await invoke(backend);
    expect(sent[0]).toEqual({ path, args });
  });

  it('listReviewForms requests pages of 50 and projects each row and the cursor', async () => {
    const { backend, sent } = recording(() =>
      success({
        page: [],
        items: [
          {
            id: 'form-1',
            year: 2030,
            rotationNumber: 1,
            rotationId: 'rot-1',
            participantId: 'part-1',
            buddyName: 'Buddy',
            juniorCommanderName: 'Ada Lim',
            juniorCommanderMemberId: 'M00010',
            buddyMemberId: 'M00002',
            ageGroup: 'RK',
            evaluationDate: 1,
            status: 'not_started',
            buddyAccessToken: 'SECRET-TOKEN',
          },
        ],
        nextCursor: 'next-token',
      })
    );
    const page = await backend.listReviewForms('sess', {
      year: 2030,
      rotationNumber: 1,
      status: 'not_started',
      cursor: 'c1',
    });
    expect(page.nextCursor).toBe('next-token');
    expect(page.items).toEqual([
      {
        id: 'form-1',
        year: 2030,
        rotationNumber: 1,
        rotationId: 'rot-1',
        participantId: 'part-1',
        buddyName: 'Buddy',
        juniorCommanderName: 'Ada Lim',
        juniorCommanderMemberId: 'M00010',
        buddyMemberId: 'M00002',
        ageGroup: 'RK',
        evaluationDate: 1,
        status: 'not_started',
      },
    ]);
    expect(JSON.stringify(page)).not.toContain('SECRET-TOKEN');
    expect(sent[0]).toEqual({
      path: 'reviewForms:listForOperator',
      args: {
        sessionId: 'sess',
        year: 2030,
        rotationNumber: 1,
        status: 'not_started',
        paginationOpts: { numItems: 50, cursor: 'c1' },
      },
    });
  });

  it('getReviewForm returns null for a missing form and posts the id', async () => {
    const { backend, sent } = recording(() => success(null));
    expect(await backend.getReviewForm('sess', 'form-x')).toBeNull();
    expect(sent[0]).toEqual({
      path: 'reviewForms:getForOperator',
      args: { sessionId: 'sess', id: 'form-x' },
    });
  });

  it('createReviewForm returns only the form id, never the stored tokens', async () => {
    const { backend, sent } = recording(() =>
      success({ formId: 'form-1', buddyAccessToken: 'SECRET-TOKEN', jcAccessToken: 'SECRET-JC' })
    );
    const result = await backend.createReviewForm('sess', {
      participantId: 'part-1',
      buddyContact: 'M00002',
    });
    expect(result).toEqual({ formId: 'form-1' });
    expect(JSON.stringify(result)).not.toContain('SECRET');
    expect(sent[0]).toEqual({
      path: 'reviewForms:createForOperator',
      args: { sessionId: 'sess', participantId: 'part-1', buddyContact: 'M00002' },
    });
  });

  it('updateReviewForm posts only the fields it was given', async () => {
    const { backend, sent } = recording(() => success({ formId: 'form-1' }));
    await backend.updateReviewForm('sess', { formId: 'form-1', buddyName: 'New Buddy' });
    expect(sent[0]).toEqual({
      path: 'reviewForms:updateParticularsForOperator',
      args: { sessionId: 'sess', formId: 'form-1', buddyName: 'New Buddy' },
    });
  });

  it('linkReviewForm posts the link mutation and returns both ids', async () => {
    const { backend, sent } = recording(() =>
      success({ formId: 'form-1', participantId: 'part-1' })
    );
    expect(
      await backend.linkReviewForm('sess', { formId: 'form-1', participantId: 'part-1' })
    ).toEqual({
      formId: 'form-1',
      participantId: 'part-1',
    });
    expect(sent[0]).toEqual({
      path: 'rotations:linkReviewFormToParticipant',
      args: { sessionId: 'sess', formId: 'form-1', participantId: 'part-1' },
    });
  });

  it.each([
    ['CONFLICT', 'conflict'],
    ['REFERENCE_IN_USE', 'reference_in_use'],
    ['NOT_FOUND', 'not_found'],
    ['INVALID_INPUT', 'invalid_input'],
    ['FORBIDDEN', 'forbidden'],
  ])('maps the typed %s error to %s without server text', async (code, kind) => {
    const backend = createBackend(async () => errorBody(code));
    const error = await captureError(
      backend.linkReviewForm('sess', { formId: 'f', participantId: 'p' })
    );
    expect(error.kind).toBe(kind);
    expect(error.message).toBe(kind);
    expect(JSON.stringify(error)).not.toContain('secret server message');
  });

  it('keeps CONFLICT free of revision details because roster conflicts carry none', async () => {
    const backend = createBackend(async () => errorBody('CONFLICT'));
    const error = await captureError(
      backend.addRotationParticipant('sess', {
        rotationId: 'r',
        applicationId: 'a',
        ageGroup: 'RK',
      })
    );
    expect(error.details).toBeUndefined();
  });
});
