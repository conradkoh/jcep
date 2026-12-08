import { ageGroupsModule } from './ageGroups';
import { applicationsModule } from './applications';
import { authModule } from './auth';
import { contactsModule } from './contacts';
import { programmeCandidatesModule } from './programmeCandidates/index';
import { programmeContentModule } from './programmeContent';
import { programmeScheduleModule } from './programmeSchedule';
import { referenceContractsModule } from './referenceContracts';
import { reviewFormsModule } from './reviewForms';
import { reviewQuestionsModule } from './reviewQuestions';
import { rotationsModule } from './rotations';
import { skillModule } from './skill';
import type { ModuleSpec } from '../core/registry';

/** Registered modules; order is the help order. */
export const MODULES: readonly ModuleSpec[] = [
  authModule,
  applicationsModule,
  contactsModule,
  programmeCandidatesModule,
  ageGroupsModule,
  reviewQuestionsModule,
  programmeScheduleModule,
  programmeContentModule,
  rotationsModule,
  reviewFormsModule,
  referenceContractsModule,
  skillModule,
];
