import { act, renderHook } from '@testing-library/react';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTokenContactPicker } from './useTokenContactPicker';

import type { ContactPickerRow } from '@/modules/directory/types';

const fake = vi.hoisted(() => ({
  result: undefined as unknown,
  queries: [] as { name: string; args: unknown }[],
}));

vi.mock('convex/react', () => ({
  useQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    fake.queries.push({ name: getFunctionName(fn), args });
    return fake.result;
  },
}));

function row(index: number, displayName = `Person ${index}`): ContactPickerRow {
  return {
    contactId: `c${index}` as ContactPickerRow['contactId'],
    memberId: `M${String(index).padStart(5, '0')}`,
    displayName,
    stage: 'commander',
    phoneLast4: null,
    birthYear: null,
  };
}

function advanceDebounce() {
  act(() => {
    vi.advanceTimersByTime(300);
  });
}

beforeEach(() => {
  fake.result = { rows: [row(1, 'Alex Tan')], refusal: null };
  fake.queries = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useTokenContactPicker', () => {
  it('sends no query with a null token', () => {
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useTokenContactPicker(null, 'buddy', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: 'al' });
    advanceDebounce();
    expect(fake.queries).toHaveLength(0);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.rows).toEqual([]);
  });

  it('sends no query and reports isTooShort for a one-character term', () => {
    const { result } = renderHook(
      ({ term }: { term: string }) => useTokenContactPicker('token-1', 'buddy', term),
      { initialProps: { term: 'a' } }
    );
    advanceDebounce();
    expect(result.current.isTooShort).toBe(true);
    expect(fake.queries).toHaveLength(0);
  });

  it('calls the token options endpoint with the token, role, and trimmed term', () => {
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useTokenContactPicker('token-1', 'juniorCommander', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: '  Al  ' });
    advanceDebounce();
    expect(fake.queries).toEqual([
      {
        name: 'reviewForms:listContactOptionsByToken',
        args: { accessToken: 'token-1', role: 'juniorCommander', search: 'Al' },
      },
    ]);
    expect(result.current.settledTerm).toBe('Al');
    expect(result.current.rows).toHaveLength(1);
  });

  it('reports loading while the endpoint result is undefined', () => {
    fake.result = undefined;
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useTokenContactPicker('token-1', 'buddy', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: 'al' });
    advanceDebounce();
    expect(result.current.isLoading).toBe(true);
    expect(result.current.rows).toEqual([]);
  });

  it('slices rows to the picker limit', () => {
    fake.result = {
      rows: Array.from({ length: 30 }, (_, index) => row(index + 1)),
      refusal: null,
    };
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useTokenContactPicker('token-1', 'buddy', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: 'pe' });
    advanceDebounce();
    expect(result.current.rows).toHaveLength(20);
  });

  it('reports an exact normalised name match', () => {
    fake.result = { rows: [row(1, 'Alex Tan'), row(2, 'Alexa Tan')], refusal: null };
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useTokenContactPicker('token-1', 'buddy', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: '  ALEX   tan ' });
    advanceDebounce();
    expect(result.current.hasExactMatch).toBe(true);

    rerender({ term: 'Alex' });
    advanceDebounce();
    expect(result.current.hasExactMatch).toBe(false);
  });

  it('returns the invalid_token refusal with no exact match', () => {
    fake.result = { rows: [], refusal: 'invalid_token' };
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useTokenContactPicker('token-1', 'buddy', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: 'al' });
    advanceDebounce();
    expect(result.current.refusal).toBe('invalid_token');
    expect(result.current.hasExactMatch).toBe(false);
    expect(result.current.rows).toEqual([]);
  });

  it('passes through the form_submitted refusal', () => {
    fake.result = { rows: [], refusal: 'form_submitted' };
    const { result, rerender } = renderHook(
      ({ term }: { term: string }) => useTokenContactPicker('token-1', 'buddy', term),
      { initialProps: { term: '' } }
    );
    rerender({ term: 'al' });
    advanceDebounce();
    expect(result.current.refusal).toBe('form_submitted');
    expect(result.current.isLoading).toBe(false);
  });
});
