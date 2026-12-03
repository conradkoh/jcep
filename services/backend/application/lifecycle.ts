import { v } from 'convex/values';

/** Publication lifecycle of a versioned record (design: `Lifecycle`). */
export const LIFECYCLES = ['draft', 'published', 'deleted'] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];

export const lifecycleValidator = v.union(
  v.literal('draft'),
  v.literal('published'),
  v.literal('deleted')
);
