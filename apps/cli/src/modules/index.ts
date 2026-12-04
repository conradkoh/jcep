import { ageGroupsModule } from './ageGroups';
import { applicationsModule } from './applications';
import { authModule } from './auth';
import { programmeCandidatesModule } from './programmeCandidates';
import { programmeContentModule } from './programmeContent';
import { programmeScheduleModule } from './programmeSchedule';
import { referenceContractsModule } from './referenceContracts';
import { reviewQuestionsModule } from './reviewQuestions';
import { rotationsModule } from './rotations';
import type { ModuleSpec } from '../core/registry';

/** Registered modules; order is the help order. */
export const MODULES: readonly ModuleSpec[] = [
  authModule,
  applicationsModule,
  programmeCandidatesModule,
  ageGroupsModule,
  reviewQuestionsModule,
  programmeScheduleModule,
  programmeContentModule,
  rotationsModule,
  referenceContractsModule,
];
