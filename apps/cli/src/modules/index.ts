import { applicationsModule } from './applications';
import { authModule } from './auth';
import { programmeCandidatesModule } from './programmeCandidates';
import type { ModuleSpec } from '../core/registry';

/** Registered modules; order is the help order. */
export const MODULES: readonly ModuleSpec[] = [
  authModule,
  applicationsModule,
  programmeCandidatesModule,
];
