import { act, renderHook } from '@testing-library/react';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PICKER_LIMIT, useContactPicker } from './useContactPicker';

interface FakeRow {
  contactId: string;
  memberId: string;
  displayName: string;
  stage: string;
  phoneLast4: string | null;
  birthYear: number | null;
}

const fake = vi.hoisted(() => ({
  rows: [] as FakeRow[],
  queries: [] as { name: string; args: unknown }[],
  rotationRows: [] as FakeRow[],
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    const name = getFunctionName(fn);
    fake.queries.push({ name, args });
    if (name === 'directory/contacts:listContacts') {
      return { items: fake.rows, nextCursor: null, truncated: false };
    }
    if (name === 'directory/contacts:searchContactsForRotation') {
      return fake.rotationRows;
    }
    return undefined;
  },
}));

function row(index: number, displayName = `Person ${index}`): FakeRow {
  return {
    contactId: `c${index}`,
    memberId: `M${String(index).padStart(5, '0')}`,
    displayName,
    stage: 'commander',
    phoneLast4: null,
    birthYear: null,
  };
}

beforeEach(() => {
  fake.rows = [row(1, 'Alex Tan')];
  fake.queries = [];
  fake.rotationRows = [row(9, 'Rotation Person')];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function advanceDebounce() {
  act(() => {
    vi.advanceTimersByTime(300);
  });
}

describe('useContactPicker', () => {
  it('sends no query and reports isTooShort for a one-character term', () => {
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useContactPicker('directory', term),
      { initialProps: { term: 'a' } }
    );
    advanceDebounce();
    rerender({ term: 'a' });
    expect(result.current.isTooShort).toBe(true);
    expect(fake.queries).toHaveLength(0);
  });

  it('uses the active commander filter in commander mode', () => {
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useContactPicker('commander', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: 'al' });
    advanceDebounce();
    expect(result.current.rows).toHaveLength(1);
    const query = fake.queries.find((item) => item.name === 'directory/contacts:listContacts');
    expect(query?.args).toEqual({
      search: 'al',
      filters: { status: 'active', stage: 'commander' },
      paginationOpts: { numItems: PICKER_LIMIT, cursor: null },
    });
  });

  it('uses an empty filter in directory mode', () => {
    const { rerender } = renderHook(
      ({ term }: { term: string }) => useContactPicker('directory', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: '  al  ' });
    advanceDebounce();
    const query = fake.queries.find((item) => item.name === 'directory/contacts:listContacts');
    expect(query?.args).toEqual({
      search: 'al',
      filters: {},
      paginationOpts: { numItems: PICKER_LIMIT, cursor: null },
    });
  });

  it('slices rows to the picker limit', () => {
    fake.rows = Array.from({ length: 30 }, (_, index) => row(index + 1));
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useContactPicker('directory', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: 'pe' });
    advanceDebounce();
    expect(result.current.rows).toHaveLength(PICKER_LIMIT);
    expect(result.current.rows).toHaveLength(20);
  });

  it('reports the trimmed settled term and an exact normalised match', () => {
    fake.rows = [row(1, 'Alex Tan'), row(2, 'Alexa Tan')];
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useContactPicker('directory', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: '  ALEX   tan ' });
    advanceDebounce();
    expect(result.current.settledTerm).toBe('ALEX   tan');
    expect(result.current.hasExactMatch).toBe(true);

    rerender({ term: 'Alex' });
    advanceDebounce();
    expect(result.current.settledTerm).toBe('Alex');
    expect(result.current.hasExactMatch).toBe(false);
  });

  it('searches the rotation query in rotation mode', () => {
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useContactPicker('rotation', term, 'r1' as never),
      { initialProps: { term: '' } }
    );
    rerender({ term: 'ro' });
    advanceDebounce();
    expect(result.current.rows).toHaveLength(1);
    expect(
      fake.queries.some(
        (item) =>
          item.name === 'directory/contacts:searchContactsForRotation' &&
          (item.args as { rotationId?: string }).rotationId === 'r1'
      )
    ).toBe(true);
  });
});
