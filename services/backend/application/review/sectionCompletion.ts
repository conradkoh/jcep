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

function isBuddyEvaluationComplete(form: CompletionForm): boolean {
  const section = form.buddyEvaluation;
  if (!section) return false;
  return [
    section.tasksParticipated,
    section.strengths,
    section.areasForImprovement,
    section.wordsOfEncouragement,
  ].every(isAnswered);
}

function isJCReflectionComplete(form: CompletionForm): boolean {
  const section = form.jcReflection;
  if (!section || !form.nextRotationPreference) return false;
  return [
    section.activitiesParticipated,
    section.learningsFromJCEP,
    section.whatToDoDifferently,
    section.goalsForNextRotation,
  ].every(isAnswered);
}

function isJCFeedbackComplete(form: CompletionForm): boolean {
  const section = form.jcFeedback;
  if (!section) return false;
  return [section.gratitudeToBuddy, section.programFeedback].every(isAnswered);
}

function isAnswered(answer: ReviewAnswer): boolean {
  return answer.answer.trim() !== '';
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
