import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { sampleApplications } from '../support/applicationFixtures';
import { createEmptyFakeState } from '../support/fakeBackend';
import type {
  FakeCandidate,
  FakeContract,
  FakeIdentity,
  FakeQuestionBank,
  FakeServerState,
} from '../support/fakeBackend';

export { ACTIVE_2025_ID, ACTIVE_2026_ID, ARCHIVED_2025_ID } from '../support/applicationFixtures';

export const E2E_DEPLOYMENT_URL = 'https://fixture-deployment.convex.cloud';
export const E2E_LOGIN_CODE = 'ABCD-EFGH';
export const E2E_PLAIN_CODE = 'ABCDEFGH';

export const E2E_IDENTITY: FakeIdentity = {
  userId: 'users_e2e_operator',
  name: 'Jane Tan',
  accessLevel: 'user',
  authMethod: 'login_code',
  permissions: ['applications:manage'],
};

export function e2eCandidates(): FakeCandidate[] {
  return [
    {
      id: 'cand-008',
      fullName: 'Grace Chan',
      birthYear: 2005,
      revision: 1,
      deleted: false,
      batchYears: [2024],
    },
    {
      id: 'cand-039',
      fullName: 'Shi En',
      birthYear: 2008,
      revision: 1,
      deleted: false,
      batchYears: [2027],
    },
    {
      id: 'cand-032',
      fullName: 'Joyce Tan',
      birthYear: 2008,
      revision: 1,
      deleted: false,
      batchYears: [2027],
    },
  ];
}

export function e2eContracts(): FakeContract[] {
  return [
    {
      id: 'rotation-calendar',
      title: 'Rotation calendar defaults',
      value: { monthDefaults: [1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3] },
    },
  ];
}

export function e2eQuestionBanks(): FakeQuestionBank[] {
  return [
    {
      id: '1:2',
      schemaVersion: 1,
      generation: 2,
      state: 'draft',
      revision: 1,
      content: {
        buddyEvaluation: {
          tasksParticipated: 'Tasks?',
          strengths: 'Strengths?',
          areasForImprovement: 'Areas?',
          wordsOfEncouragement: 'Encouragement?',
        },
        jcReflection: {
          activitiesParticipated: 'Activities?',
          learningsFromJCEP: 'Learnings?',
          whatToDoDifferently: 'Differently?',
          goalsForNextRotation: 'Goals?',
        },
        jcFeedback: { gratitudeToBuddy: 'Gratitude?', programFeedback: 'Feedback?' },
      },
    },
  ];
}

export function e2eServerState(): FakeServerState {
  return {
    ...createEmptyFakeState(),
    codes: { [E2E_PLAIN_CODE]: { outcome: 'grant', identity: E2E_IDENTITY } },
    applications: sampleApplications(),
    candidates: e2eCandidates(),
    contracts: e2eContracts(),
    questionBanks: e2eQuestionBanks(),
    referenceWritesEnabled: true,
  };
}

export function writeServerState(path: string, state: FakeServerState): void {
  writeFileSync(path, JSON.stringify(state, null, 2));
}

export function credentialFile(configHome: string, target: 'prod' | 'dev'): string {
  return join(configHome, 'jcep', 'credentials', `${target}.json`);
}

export function writeCredentialFile(options: {
  configHome: string;
  target: 'prod' | 'dev';
  sessionId: string;
  deploymentUrl?: string;
  savedAt?: number;
}): string {
  const dir = join(options.configHome, 'jcep', 'credentials');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = credentialFile(options.configHome, options.target);
  const payload = {
    version: 1,
    target: options.target,
    deploymentUrl: options.deploymentUrl ?? E2E_DEPLOYMENT_URL,
    sessionId: options.sessionId,
    savedAt: options.savedAt ?? 1_700_000_000_000,
  };
  writeFileSync(file, `${JSON.stringify(payload)}\n`, { mode: 0o600 });
  return file;
}
