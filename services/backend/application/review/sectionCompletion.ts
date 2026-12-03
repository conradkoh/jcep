import { completionSectionKeys } from './contract';
import type { AgeGroup } from '../programme/ageGroups';

export interface ReviewAnswer {
  answer: string;
}

export interface BuddyEvaluationSection {
  tasksParticipated: ReviewAnswer;
  strengths: ReviewAnswer;
  areasForImprovement: ReviewAnswer;
  wordsOfEncouragement: ReviewAnswer;
}

export interface JCReflectionSection {
  activitiesParticipated: ReviewAnswer;
  learningsFromJCEP: ReviewAnswer;
  whatToDoDifferently: ReviewAnswer;
  goalsForNextRotation: ReviewAnswer;
}

export interface JCFeedbackSection {
  gratitudeToBuddy: ReviewAnswer;
  programFeedback: ReviewAnswer;
}

/** Only the fields completion reads; `Doc<'reviewForms'>` and the web `ReviewForm` both fit. */
export interface CompletionForm {
  buddyEvaluation: BuddyEvaluationSection | null;
  jcReflection: JCReflectionSection | null;
  jcFeedback: JCFeedbackSection | null;
  nextRotationPreference: AgeGroup | null;
}

export interface SectionCompletionSummary {
  buddyEvaluation: boolean;
  jcReflection: boolean;
  jcFeedback: boolean;
  allComplete: boolean;
  completedCount: number;
  totalSections: number;
}

export function isBuddyEvaluationComplete(form: CompletionForm): boolean {
  if (!form.buddyEvaluation) return false;
  const { tasksParticipated, strengths, areasForImprovement, wordsOfEncouragement } =
    form.buddyEvaluation;
  return (
    tasksParticipated.answer.trim() !== '' &&
    strengths.answer.trim() !== '' &&
    areasForImprovement.answer.trim() !== '' &&
    wordsOfEncouragement.answer.trim() !== ''
  );
}

export function isJCReflectionComplete(form: CompletionForm): boolean {
  if (!form.jcReflection || !form.nextRotationPreference) return false;
  const { activitiesParticipated, learningsFromJCEP, whatToDoDifferently, goalsForNextRotation } =
    form.jcReflection;
  return (
    activitiesParticipated.answer.trim() !== '' &&
    learningsFromJCEP.answer.trim() !== '' &&
    whatToDoDifferently.answer.trim() !== '' &&
    goalsForNextRotation.answer.trim() !== ''
  );
}

export function isJCFeedbackComplete(form: CompletionForm): boolean {
  if (!form.jcFeedback) return false;
  const { gratitudeToBuddy, programFeedback } = form.jcFeedback;
  return gratitudeToBuddy.answer.trim() !== '' && programFeedback.answer.trim() !== '';
}

export function isFormFullyComplete(form: CompletionForm): boolean {
  return (
    isBuddyEvaluationComplete(form) && isJCReflectionComplete(form) && isJCFeedbackComplete(form)
  );
}

export function getSectionCompletionSummary(form: CompletionForm): SectionCompletionSummary {
  const buddyEvaluation = isBuddyEvaluationComplete(form);
  const jcReflection = isJCReflectionComplete(form);
  const jcFeedback = isJCFeedbackComplete(form);
  const completedCount = [buddyEvaluation, jcReflection, jcFeedback].filter(Boolean).length;
  const totalSections = completionSectionKeys.length;
  return {
    buddyEvaluation,
    jcReflection,
    jcFeedback,
    allComplete: completedCount === totalSections,
    completedCount,
    totalSections,
  };
}
