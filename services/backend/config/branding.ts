/**
 * Deployment brand literals (design A16). Static Next metadata, the manifest route and runtime
 * copy import these; nothing here is runtime-editable or network-loaded.
 */
const name = 'JCEP';

export const brand = {
  name,
  shortName: name,
  description: 'Junior Commander Exposure Programme',
  organization: 'Royal Rangers Singapore Outpost 1',
  pwaInitialFallback: 'App',
} as const;

export type Brand = typeof brand;
