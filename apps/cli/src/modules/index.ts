import { ageGroupsModule } from './ageGroups';
import { anonymousNameWordsModule } from './anonymousNameWords';
import { applicationsModule } from './applications';
import { appVersionModule } from './appVersion';
import { authModule } from './auth';
import { directoryLabelsModule } from './directoryLabels';
import { programmeCandidatesModule } from './programmeCandidates';
import { programmeScheduleModule } from './programmeSchedule';
import { signupSettingsModule } from './signupSettings';
import type { ModuleSpec } from '../core/registry';

/** Registered modules; order is the help order. */
export const MODULES: readonly ModuleSpec[] = [
  authModule,
  applicationsModule,
  programmeCandidatesModule,
  ageGroupsModule,
  directoryLabelsModule,
  anonymousNameWordsModule,
  signupSettingsModule,
  programmeScheduleModule,
  appVersionModule,
];
