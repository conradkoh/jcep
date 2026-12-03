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
      bodies.push(typeof init?.body === 'string' ? init.body : '');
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

describe('createConvexBackend: no fabricated update fields', () => {
  it('refuses an update whose required field is absent without calling the backend', async () => {
    const bodies: string[] = [];
    const backend = createBackend(async (_input, init) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return success({ id: 'signup', allowedMethods: ['self'], revision: 2 });
    });

    await expectKind(
      backend.writeReference('sess', 'signup-settings', {
        operation: 'update',
        id: 'signup',
        expectedRevision: 1,
        value: {},
      }),
      'invalid_input'
    );
    await expectKind(
      backend.writeReference('sess', 'directory-labels', {
        operation: 'update',
        id: 'jcep_admin',
        expectedRevision: 1,
        value: {},
      }),
      'invalid_input'
    );
    await expectKind(
      backend.writeReference('sess', 'app-version', {
        operation: 'update',
        id: 'version',
        expectedRevision: 1,
        value: {},
      }),
      'invalid_input'
    );
    expect(bodies).toEqual([]);
  });

  it('passes a supplied field through unchanged', async () => {
    const bodies: string[] = [];
    const backend = createBackend(async (_input, init) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return success({ id: 'signup', allowedMethods: ['self'], revision: 2 });
    });

    const result = await backend.writeReference('sess', 'signup-settings', {
      operation: 'update',
      id: 'signup',
      expectedRevision: 1,
      value: { allowedMethods: ['self'] },
    });
    expect(result).toEqual({ id: 'signup', allowedMethods: ['self'], revision: 2 });

    const body = JSON.parse(bodies[0]) as { path: string; args: [Record<string, unknown>] };
    expect(body.path).toBe('signupSettings:update');
    expect(body.args[0]).toEqual({
      sessionId: 'sess',
      key: 'signup',
      expectedRevision: 1,
      allowedMethods: ['self'],
    });
  });
});
