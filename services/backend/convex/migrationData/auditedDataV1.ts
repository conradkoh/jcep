/**
 * The immutable bootstrap input for the audited reference data.
 *
 * This snapshot is frozen: runtime code must never import it. Only the schema type and the
 * bootstrap migrations read it, and every value here is copied verbatim from the audited source.
 * No timestamps, `_id`s or revisions belong in this file.
 */

import type { AgeGroup } from '../../application/programme/ageGroups';

export const REFERENCE_SEED_KEY = 'audited-data-v1' as const;

export const SEED_GROUPS = [
  'candidates',
  'age-groups',
  'programme-schedule',
  'review-questions',
  'programme-content',
] as const;
export type SeedGroup = (typeof SEED_GROUPS)[number];

export interface SeedCandidate {
  candidateId: string;
  fullName: string;
  birthYear: number;
}

export const candidateSeedRows: readonly SeedCandidate[] = [
  // Born 2008 … Born 2005, copied verbatim from the audited candidate list at e9d167d.
  { candidateId: 'cand-032', fullName: 'Joyce Tan', birthYear: 2008 },
  { candidateId: 'cand-033', fullName: 'Evangelynn Lim', birthYear: 2008 },
  { candidateId: 'cand-034', fullName: "Ch'i Hui Tan", birthYear: 2008 },
  { candidateId: 'cand-035', fullName: 'Lavie Tan', birthYear: 2008 },
  { candidateId: 'cand-036', fullName: 'Sean Quek', birthYear: 2008 },
  { candidateId: 'cand-037', fullName: 'Jonathan Ho', birthYear: 2008 },
  { candidateId: 'cand-038', fullName: 'Anne Tay', birthYear: 2008 },
  { candidateId: 'cand-039', fullName: 'Shi En', birthYear: 2008 },
  { candidateId: 'cand-026', fullName: 'Elisabelle Lim', birthYear: 2007 },
  { candidateId: 'cand-027', fullName: 'Eugenia Heng', birthYear: 2007 },
  { candidateId: 'cand-028', fullName: 'Hannah Cheong', birthYear: 2007 },
  { candidateId: 'cand-029', fullName: 'Jareb Seow', birthYear: 2007 },
  { candidateId: 'cand-030', fullName: 'Jeremiah Chua', birthYear: 2007 },
  { candidateId: 'cand-031', fullName: 'Nicholas Dubs', birthYear: 2007 },
  { candidateId: 'cand-021', fullName: 'Emma Tiah', birthYear: 2006 },
  { candidateId: 'cand-022', fullName: 'Joash Cheong', birthYear: 2006 },
  { candidateId: 'cand-023', fullName: 'Katie Tan', birthYear: 2006 },
  { candidateId: 'cand-024', fullName: 'Racheal Tan', birthYear: 2006 },
  { candidateId: 'cand-025', fullName: 'Tan Chih-Yu', birthYear: 2006 },
  { candidateId: 'cand-008', fullName: 'Grace Chan', birthYear: 2005 },
  { candidateId: 'cand-009', fullName: 'Jacqueline Gabrielle', birthYear: 2005 },
  { candidateId: 'cand-010', fullName: 'Jonadab Tan', birthYear: 2005 },
  { candidateId: 'cand-011', fullName: 'Lim Han', birthYear: 2005 },
  { candidateId: 'cand-012', fullName: 'Ranen Seow', birthYear: 2005 },
  { candidateId: 'cand-013', fullName: 'Tan Tian Sheng', birthYear: 2005 },
  { candidateId: 'cand-014', fullName: 'Brandon Lee', birthYear: 2005 },
  { candidateId: 'cand-015', fullName: 'Chester Seah', birthYear: 2005 },
  { candidateId: 'cand-016', fullName: 'Emmanuel Koh', birthYear: 2005 },
  { candidateId: 'cand-017', fullName: 'Jonathan Lim', birthYear: 2005 },
  { candidateId: 'cand-018', fullName: 'Joshel Lim', birthYear: 2005 },
  { candidateId: 'cand-019', fullName: 'Meryl Lyn Pang', birthYear: 2005 },
  { candidateId: 'cand-020', fullName: 'Raeanne Cheong', birthYear: 2005 },
];

/** The active count per birth year the seed rows must reproduce: 13 / 5 / 6 / 8. */
export const candidateSeedCountsByBirthYear: ReadonlyMap<number, number> = new Map([
  [2005, 13],
  [2006, 5],
  [2007, 6],
  [2008, 8],
]);

export interface SeedAgeGroupOption {
  code: AgeGroup;
  reviewLabel: string;
  applicationDescriptionOverride: string | null;
}

/**
 * Copied verbatim from the two audited label maps at e9d167d:
 * `apps/webapp/src/modules/jcep/utils/ageGroupLabels.ts` (review labels) and
 * `apps/webapp/src/app/apply/page.tsx:37` + `…/applications/[id]/page.tsx:25` (application text).
 * RK keeps the old `Rangers Kids` spelling in the application context only (design C1).
 */
export const ageGroupOptionSeedRows: readonly SeedAgeGroupOption[] = [
  { code: 'RK', reviewLabel: 'Ranger Kids', applicationDescriptionOverride: 'Rangers Kids' },
  { code: 'DR', reviewLabel: 'Discovery Rangers', applicationDescriptionOverride: null },
  { code: 'AR', reviewLabel: 'Adventure Rangers', applicationDescriptionOverride: null },
  { code: 'ER', reviewLabel: 'Expedition Rangers', applicationDescriptionOverride: null },
];

/** Copied verbatim from `apps/webapp/src/app/app/page.tsx:89-92` at e9d167d. */
export const programmeScheduleSeed = {
  key: 'schedule',
  url: 'https://docs.google.com/spreadsheets/d/1oCii9CYZiTNhEi9IEkRD_40eTTzl4EAuyJPR9aBnZKI/edit?usp=drivesdk',
  title: 'JCEP 2026 Schedule',
  description: 'View the programme schedule and important dates',
} as const;

/**
 * Copied verbatim from `apps/webapp/src/modules/review/components/v1/formQuestions.ts` at
 * e9d167d: ten prompts, exact punctuation and order (design A3).
 */
export const reviewQuestionBankSeed = {
  schemaVersion: 1,
  generation: 1,
  content: {
    buddyEvaluation: {
      tasksParticipated: 'What were some tasks that the Junior Commander participated in?',
      strengths:
        "What are some of the Junior Commander's strengths, and which areas did they perform well in?",
      areasForImprovement: 'What are some areas of improvement for the Junior Commander?',
      wordsOfEncouragement: 'Any words of encouragement for the Junior Commander?',
    },
    jcReflection: {
      activitiesParticipated: 'What were some activities that you participated in?',
      learningsFromJCEP: 'What have you learned in your experience during the JCEP?',
      whatToDoDifferently: 'Is there anything you would have done differently in this rotation?',
      goalsForNextRotation:
        'What are some things you would do differently in your next rotation? Any areas that you need encouragement in / prayer for?',
    },
    jcFeedback: {
      gratitudeToBuddy: 'Any words of encouragement / gratitude to your buddy? :)',
      programFeedback: 'Any feedback for the JCEP programme?',
    },
  },
} as const;

/**
 * Copied verbatim from `apps/webapp/src/app/apply/page.tsx` (step 1) at e9d167d (design A14/A15):
 * the 2025 application heading, Motto, Pledge, the eight ordered Code entries and the
 * acknowledgement paragraph. `motto.emphasis` renders as `"Ready"` followed by ` - ` then the body.
 */
export const programmeApplicationContentSeed = {
  generation: 1,
  content: {
    heading: 'Royal Rangers Outpost 1 - Junior Commander Exposure Programme 2025',
    motto: {
      title: 'Royal Rangers Motto',
      emphasis: 'Ready',
      body: "Meaning of Motto: Ready for anything! Ready to work, play, serve, worship, live, and obey God's Word.",
    },
    pledge: {
      title: 'Royal Rangers Pledge',
      body: "With God's help, I will do my best to: Serve God, my church, and my fellow man. To live by the Ranger Code. To make the golden rule my daily rule.",
    },
    code: {
      title: 'Royal Rangers Code',
      entries: [
        { label: 'ALERT', body: 'He is mentally, physically, and spiritually alert.' },
        { label: 'CLEAN', body: 'He is clean in body, mind, and speech.' },
        { label: 'HONEST', body: 'He does not lie, cheat, or steal.' },
        { label: 'COURAGEOUS', body: 'He is brave in spite of danger, criticism, or threats.' },
        { label: 'LOYAL', body: 'He is faithful to his church, family, outpost, and friends.' },
        { label: 'COURTEOUS', body: 'He is polite, kind, and thoughtful.' },
        { label: 'OBEDIENT', body: 'He obeys his parents, leaders, and those in authority.' },
        { label: 'SPIRITUAL', body: 'He prays, reads the Bible, and witnesses.' },
      ],
    },
    acknowledgement:
      'By applying for this programme, I agree to commit to coming for weekly programmes, and understand that my mentor(s) may give me feedback with the intention of preparing me to readiness towards becoming a commander.',
  },
} as const;

export function isSeedGroup(value: string): value is SeedGroup {
  return (SEED_GROUPS as readonly string[]).includes(value);
}
