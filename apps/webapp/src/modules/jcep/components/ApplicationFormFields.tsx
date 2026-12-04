'use client';

import type { AgeGroupOption } from '@workspace/backend/application/programme/ageGroups';

import { AgeGroupRadioOptions } from './AgeGroupRadioOptions';
import type { AgeGroup } from '../types';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';

const REQUIRED_STAR = <span className="text-red-600 dark:text-red-400">*</span>;

interface TextFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  error?: string;
}

/** Full-name input shared by the application wizard and the edit form. */
export function FullNameField({ value, onChange, placeholder, error }: TextFieldProps) {
  return (
    <div>
      <Label htmlFor="fullName">Full Name {REQUIRED_STAR}</Label>
      <Input
        id="fullName"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1"
      />
      {error && <p className="text-sm text-red-600 dark:text-red-400 mt-1">{error}</p>}
    </div>
  );
}

/** Contact-number input shared by the application wizard and the edit form. */
export function ContactNumberField({ value, onChange, placeholder, error }: TextFieldProps) {
  return (
    <div>
      <Label htmlFor="contactNumber">Contact Number {REQUIRED_STAR}</Label>
      <Input
        id="contactNumber"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1"
      />
      {error && <p className="text-sm text-red-600 dark:text-red-400 mt-1">{error}</p>}
    </div>
  );
}

interface AgeGroupChoiceFieldProps {
  choice: 1 | 2;
  options: readonly AgeGroupOption[];
  value: AgeGroup | '';
  onChange: (value: AgeGroup) => void;
  error?: string;
  /** The edit form offers an explicit "No second choice" radio. */
  includeNoSecondChoice?: boolean;
}

/** One age-group radio group, including the edit form's "No second choice" row. */
function AgeGroupChoiceField({
  choice,
  options,
  value,
  onChange,
  error,
  includeNoSecondChoice = false,
}: AgeGroupChoiceFieldProps) {
  return (
    <div>
      <Label htmlFor={`ageGroupChoice${choice}`}>
        {choice === 1 ? (
          <>Age Group Choice 1 {REQUIRED_STAR}</>
        ) : (
          <>Age Group Choice 2 (Optional)</>
        )}
      </Label>
      <RadioGroup
        value={value}
        onValueChange={(next) => onChange(next as AgeGroup)}
        className="mt-2 space-y-3"
      >
        {includeNoSecondChoice && (
          <div className="flex items-center space-x-2">
            <RadioGroupItem value="" id="choice2-none" />
            <Label htmlFor="choice2-none" className="font-normal cursor-pointer">
              No second choice
            </Label>
          </div>
        )}
        <AgeGroupRadioOptions options={options} choice={choice} />
      </RadioGroup>
      {error && <p className="text-sm text-red-600 dark:text-red-400 mt-2">{error}</p>}
    </div>
  );
}

interface ReasonFieldProps {
  choice: 1 | 2;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  placeholder: string;
}

/** Reason textarea shared by both choice groups and both application forms. */
function ReasonField({ choice, value, onChange, error, placeholder }: ReasonFieldProps) {
  return (
    <div>
      <Label htmlFor={`reasonForChoice${choice}`}>
        Reason for Choice {choice} {REQUIRED_STAR}
      </Label>
      <Textarea
        id={`reasonForChoice${choice}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1"
        rows={4}
      />
      {error && <p className="text-sm text-red-600 dark:text-red-400 mt-1">{error}</p>}
    </div>
  );
}

interface ServingPreferencesEditorProps {
  options: readonly AgeGroupOption[];
  choice1: AgeGroup | '';
  reason1: string;
  choice2: AgeGroup | '';
  reason2: string;
  onChoice1Change: (value: AgeGroup) => void;
  onReason1Change: (value: string) => void;
  onChoice2Change: (value: AgeGroup) => void;
  onReason2Change: (value: string) => void;
  choice1Error?: string;
  reason1Error?: string;
  reason2Error?: string;
  reasonPlaceholder: string;
  /** The edit form offers an explicit "No second choice" radio. */
  includeNoSecondChoice?: boolean;
}

/**
 * The whole serving-preferences editor shared by the wizard's step 3 and the admin edit form.
 * Keeping it in one component is what stops the two forms drifting apart.
 */
function ServingPreferencesEditor({
  options,
  choice1,
  reason1,
  choice2,
  reason2,
  onChoice1Change,
  onReason1Change,
  onChoice2Change,
  onReason2Change,
  choice1Error,
  reason1Error,
  reason2Error,
  reasonPlaceholder,
  includeNoSecondChoice = false,
}: ServingPreferencesEditorProps) {
  return (
    <>
      <AgeGroupChoiceField
        choice={1}
        options={options}
        value={choice1}
        onChange={onChoice1Change}
        error={choice1Error}
      />
      <ReasonField
        choice={1}
        value={reason1}
        onChange={onReason1Change}
        error={reason1Error}
        placeholder={reasonPlaceholder}
      />
      <div className="border-t pt-4">
        <AgeGroupChoiceField
          choice={2}
          options={options}
          value={choice2}
          onChange={onChoice2Change}
          includeNoSecondChoice={includeNoSecondChoice}
        />
      </div>
      {choice2 && (
        <ReasonField
          choice={2}
          value={reason2}
          onChange={onReason2Change}
          error={reason2Error}
          placeholder={reasonPlaceholder}
        />
      )}
    </>
  );
}

/** The serving-preference fields both forms hold. */
export interface ServingPreferencesValue {
  ageGroupChoice1: AgeGroup | '';
  reasonForChoice1: string;
  ageGroupChoice2: AgeGroup | '';
  reasonForChoice2: string;
}

/** The validation messages for the serving-preference fields. */
export interface ServingPreferencesErrors {
  ageGroupChoice1?: string;
  reasonForChoice1?: string;
  reasonForChoice2?: string;
}

interface ServingPreferencesSectionProps {
  options: readonly AgeGroupOption[];
  value: ServingPreferencesValue;
  onChange: (patch: Partial<ServingPreferencesValue>) => void;
  errors: ServingPreferencesErrors;
  reasonPlaceholder: string;
  includeNoSecondChoice?: boolean;
}

/** The complete step-3 serving-preferences block shared by the wizard and the edit form. */
export function ServingPreferencesSection({
  options,
  value,
  onChange,
  errors,
  reasonPlaceholder,
  includeNoSecondChoice = false,
}: ServingPreferencesSectionProps) {
  return (
    <div className="space-y-6">
      <ServingPreferencesEditor
        options={options}
        choice1={value.ageGroupChoice1}
        reason1={value.reasonForChoice1}
        choice2={value.ageGroupChoice2}
        reason2={value.reasonForChoice2}
        onChoice1Change={(ageGroupChoice1) => onChange({ ageGroupChoice1 })}
        onReason1Change={(reasonForChoice1) => onChange({ reasonForChoice1 })}
        onChoice2Change={(ageGroupChoice2) => onChange({ ageGroupChoice2 })}
        onReason2Change={(reasonForChoice2) => onChange({ reasonForChoice2 })}
        choice1Error={errors.ageGroupChoice1}
        reason1Error={errors.reasonForChoice1}
        reason2Error={errors.reasonForChoice2}
        reasonPlaceholder={reasonPlaceholder}
        includeNoSecondChoice={includeNoSecondChoice}
      />
    </div>
  );
}
