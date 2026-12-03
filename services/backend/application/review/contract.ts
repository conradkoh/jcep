import { v } from 'convex/values';

/** Structure 1 is the only renderer shipped; new wording is a new published bank on this axis. */
export const CURRENT_REVIEW_SCHEMA_VERSION = 1;
export const SUPPORTED_REVIEW_SCHEMA_VERSIONS = [1] as const;

/** Generation 1 is the wording every deployed client already carries. */
export const BASELINE_QUESTION_BANK_GENERATION = 1;

/** Status order, display label, and the sentence-case variant the admin filter uses. */
export const reviewStatuses = [
  { code: 'not_started', label: 'Not Started', filterLabel: 'Not Started' },
  { code: 'in_progress', label: 'In Progress', filterLabel: 'In progress' },
  { code: 'complete', label: 'Complete', filterLabel: 'Complete' },
  { code: 'submitted', label: 'Submitted', filterLabel: 'Submitted' },
] as const;

export type ReviewStatus = (typeof reviewStatuses)[number]['code'];

export const reviewStatusValidator = v.union(
  v.literal('not_started'),
  v.literal('in_progress'),
  v.literal('complete'),
  v.literal('submitted')
);

/** Four displayed sections; three of them count toward completion (design B2). */
export const reviewSections = [
  { key: 'particulars', label: 'Particulars', countsTowardCompletion: false },
  { key: 'buddyEvaluation', label: 'Buddy Evaluation', countsTowardCompletion: true },
  { key: 'jcReflection', label: 'JC Reflection', countsTowardCompletion: true },
  { key: 'jcFeedback', label: 'JC Feedback', countsTowardCompletion: true },
] as const;

export type ReviewSectionKey = (typeof reviewSections)[number]['key'];

export const completionSectionKeys = [
  'buddyEvaluation',
  'jcReflection',
  'jcFeedback',
] as const satisfies readonly ReviewSectionKey[];

/** Prompt keys per section, in render order. The wording itself lives in the database. */
export const buddyEvaluationQuestionKeys = [
  'tasksParticipated',
  'strengths',
  'areasForImprovement',
  'wordsOfEncouragement',
] as const;
export const jcReflectionQuestionKeys = [
  'activitiesParticipated',
  'learningsFromJCEP',
  'whatToDoDifferently',
  'goalsForNextRotation',
] as const;
export const jcFeedbackQuestionKeys = ['gratitudeToBuddy', 'programFeedback'] as const;

/** One validator for the ten structure-1 prompts; mirrors the `Questions` DTO exactly. */
export const questionsValidator = v.object({
  buddyEvaluation: v.object({
    tasksParticipated: v.string(),
    strengths: v.string(),
    areasForImprovement: v.string(),
    wordsOfEncouragement: v.string(),
  }),
  jcReflection: v.object({
    activitiesParticipated: v.string(),
    learningsFromJCEP: v.string(),
    whatToDoDifferently: v.string(),
    goalsForNextRotation: v.string(),
  }),
  jcFeedback: v.object({
    gratitudeToBuddy: v.string(),
    programFeedback: v.string(),
  }),
});
