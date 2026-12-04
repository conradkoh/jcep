/**
 * Result of a public read whose backing configuration may be absent or incomplete
 * (design: `Ready<T>`). The caller renders the loading, ready and unavailable states;
 * the value is never `undefined` and never a partial projection.
 */
export type Ready<T> =
  { ready: true; value: T } | { ready: false; code: 'CONFIG_NOT_READY' | 'NOT_FOUND' };
