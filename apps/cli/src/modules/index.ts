import { ageGroupsModule } from './ageGroups';
import { anonymousNameWordsModule } from './anonymousNameWords';
import { applicationsModule } from './applications';
import { appVersionModule } from './appVersion';
import { authModule } from './auth';
import { directoryLabelsModule } from './directoryLabels';
import { invitesModule } from './invites';
import { programmeCandidatesModule } from './programmeCandidates';
import { programmeContentModule } from './programmeContent';
import { programmeScheduleModule } from './programmeSchedule';
import { referenceContractsModule } from './referenceContracts';
import { reviewQuestionsModule } from './reviewQuestions';
import { rotationsModule } from './rotations';
import { signupSettingsModule } from './signupSettings';
import type { ModuleSpec } from '../core/registry';

/** Registered modules; order is the help order. */
export const MODULES: readonly ModuleSpec[] = [
  authModule,
  applicationsModule,
  programmeCandidatesModule,
  ageGroupsModule,
  reviewQuestionsModule,
  directoryLabelsModule,
  anonymousNameWordsModule,
  signupSettingsModule,
  programmeScheduleModule,
  programmeContentModule,
  appVersionModule,
  rotationsModule,
  invitesModule,
  referenceContractsModule,
];
