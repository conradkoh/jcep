import { v } from 'convex/values';

/** Publication lifecycle of a versioned record (design: `Lifecycle`). */
const LIFECYCLES = ['draft', 'published', 'deleted'] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];

export const lifecycleValidator = v.union(
  v.literal(LIFECYCLES[0]),
  v.literal(LIFECYCLES[1]),
  v.literal(LIFECYCLES[2])
);
