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
