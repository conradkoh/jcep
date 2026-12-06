'use client';

import type { ProgrammeApplicationCopy as ProgrammeCopy } from '@workspace/backend/application/referenceOperatorContracts';
import { api } from '@workspace/backend/convex/_generated/api';
import { useMutation } from 'convex/react';
import { useSessionId } from 'convex-helpers/react/sessions';
import { CheckCircle2, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import {
  ContactNumberField,
  FullNameField,
  ServingPreferencesSection,
} from '@/modules/jcep/components/ApplicationFormFields';
import { ProgrammeApplicationCopy } from '@/modules/jcep/components/ProgrammeApplicationCopy';
import {
  useAgeGroupOptions,
  type AgeGroupOptionsState,
} from '@/modules/jcep/hooks/useAgeGroupOptions';
import { usePinnedProgrammeContent } from '@/modules/jcep/hooks/usePinnedProgrammeContent';
import type { AgeGroup } from '@/modules/jcep/types';

interface FormData {
  // Step 1 - Acknowledgement
  acknowledgedMottoAndPledge: boolean;

  // Step 2 - Personal Particulars
  fullName: string;
  contactNumber: string;

  // Step 3 - Serving Preferences
  ageGroupChoice1: AgeGroup | '';
  reasonForChoice1: string;
  ageGroupChoice2: AgeGroup | '';
  reasonForChoice2: string;
}

type FormErrors = Partial<Record<keyof FormData, string>>;

const TOTAL_STEPS = 4;
const FORM_UNAVAILABLE_MESSAGE =
  'The application form is temporarily unavailable. Please refresh the page and try again.';

interface StepProps {
  formData: FormData;
  setFormData: Dispatch<SetStateAction<FormData>>;
  errors: FormErrors;
}

function StepOne({
  published,
  formData,
  setFormData,
  errors,
}: StepProps & { published: ProgrammeCopy }) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-foreground mb-4">Introduction</h2>
        <p className="text-muted-foreground mb-6">
          We are delighted that you are interested to consider Royal Rangers as a ministry you would
          like to serve in. The journey to becoming a commander is a challenging and rewarding
          opportunity for growth - Mentally, Physically, Spiritually, Socially.
        </p>
      </div>

      <div className="space-y-4">
        <ProgrammeApplicationCopy content={published} />
      </div>

      <div className="pt-4 border-t">
        <div className="flex items-start space-x-3">
          <Checkbox
            id="acknowledgement"
            checked={formData.acknowledgedMottoAndPledge}
            onCheckedChange={(checked) =>
              setFormData({ ...formData, acknowledgedMottoAndPledge: !!checked })
            }
          />
          <div className="grid gap-1.5 leading-none">
            <label
              htmlFor="acknowledgement"
              className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer"
            >
              I acknowledge and agree
            </label>
            <p className="text-sm text-muted-foreground">{published.acknowledgement}</p>
          </div>
        </div>
        {errors.acknowledgedMottoAndPledge && (
          <p className="text-sm text-red-600 dark:text-red-400 mt-2">
            {errors.acknowledgedMottoAndPledge}
          </p>
        )}
      </div>
    </div>
  );
}

function StepTwo({ formData, setFormData, errors }: StepProps) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-foreground mb-2">Personal Particulars</h2>
        <p className="text-muted-foreground mb-6">
          Your personal particulars will be used to add you to group chats and will be shared with
          your assigned mentor.
        </p>
      </div>

      <div className="space-y-4">
        <FullNameField
          value={formData.fullName}
          onChange={(fullName) => setFormData({ ...formData, fullName })}
          placeholder="Enter your full name"
          error={errors.fullName}
        />
        <ContactNumberField
          value={formData.contactNumber}
          onChange={(contactNumber) => setFormData({ ...formData, contactNumber })}
          placeholder="Enter your contact number"
          error={errors.contactNumber}
        />
      </div>
    </div>
  );
}

function StepThree({
  ageGroups,
  formData,
  setFormData,
  errors,
}: StepProps & { ageGroups: AgeGroupOptionsState }) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-foreground mb-2">Serving Preferences</h2>
        <p className="text-muted-foreground mb-6">
          As part of the programme, you will have at least one rotation where an age group will be
          pre-assigned. Later on, there will be opportunities to also serve in an age group of your
          choice. Do take some time to pray before filling in this section.
        </p>
        <p className="text-sm text-muted-foreground italic">
          Note: Your mentors and/or the JCEP team may reach out to you to discuss to see if you are
          willing to consider another age group if needs arise, or to discuss suitability.
        </p>
      </div>

      <ServingPreferencesSection
        options={ageGroups.options}
        value={formData}
        onChange={(patch) => setFormData({ ...formData, ...patch })}
        errors={errors}
        reasonPlaceholder="Please explain why you chose this age group..."
      />
    </div>
  );
}

function StepFour({ formData }: { formData: FormData }) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-foreground mb-2">Review & Submit</h2>
        <p className="text-muted-foreground mb-6">
          Please review your application before submitting. You can go back to edit any section if
          needed.
        </p>
      </div>

      <div className="space-y-4">
        <div className="p-4 bg-accent/40 rounded-md">
          <h3 className="font-semibold text-foreground mb-3">Personal Information</h3>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Full Name:</dt>
              <dd className="font-medium text-foreground">{formData.fullName}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Contact Number:</dt>
              <dd className="font-medium text-foreground">{formData.contactNumber}</dd>
            </div>
          </dl>
        </div>

        <div className="p-4 bg-accent/40 rounded-md">
          <h3 className="font-semibold text-foreground mb-3">Serving Preferences</h3>
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-muted-foreground mb-1">Age Group Choice 1:</dt>
              <dd className="font-medium text-foreground">{formData.ageGroupChoice1}</dd>
              <dd className="text-muted-foreground mt-1">{formData.reasonForChoice1}</dd>
            </div>
            {formData.ageGroupChoice2 && (
              <div className="mt-3 pt-3 border-t border-border">
                <dt className="text-muted-foreground mb-1">Age Group Choice 2:</dt>
                <dd className="font-medium text-foreground">{formData.ageGroupChoice2}</dd>
                <dd className="text-muted-foreground mt-1">{formData.reasonForChoice2}</dd>
              </div>
            )}
          </dl>
        </div>

        <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-md border border-blue-200 dark:border-blue-800">
          <p className="text-sm text-blue-800 dark:text-blue-300">
            <span className="font-semibold">Important:</span> By submitting this application, you
            acknowledge that you have read and agree to the Royal Rangers Motto, Pledge, and Code,
            and commit to attending weekly programmes.
          </p>
        </div>
      </div>
    </div>
  );
}

interface WizardNavigationProps {
  currentStep: number;
  isSubmitting: boolean;
  onBack: () => void;
  onNext: () => void;
  onSubmit: () => void;
}

function WizardNavigation({
  currentStep,
  isSubmitting,
  onBack,
  onNext,
  onSubmit,
}: WizardNavigationProps) {
  return (
    <div className="flex justify-between mt-8 pt-6 border-t">
      <Button variant="outline" onClick={onBack} disabled={currentStep === 1 || isSubmitting}>
        <ChevronLeft className="w-4 h-4 mr-2" />
        Back
      </Button>

      {currentStep < TOTAL_STEPS ? (
        <Button onClick={onNext}>
          Next
          <ChevronRight className="w-4 h-4 ml-2" />
        </Button>
      ) : (
        <Button onClick={onSubmit} disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Submitting...
            </>
          ) : (
            <>Submit Application</>
          )}
        </Button>
      )}
    </div>
  );
}

interface ApplyFormProps extends StepProps {
  published: ProgrammeCopy;
  ageGroups: AgeGroupOptionsState;
  currentStep: number;
  progressPercentage: number;
  isSubmitting: boolean;
  onBack: () => void;
  onNext: () => void;
  onSubmit: () => void;
}

function ApplyForm({
  published,
  ageGroups,
  currentStep,
  progressPercentage,
  isSubmitting,
  formData,
  setFormData,
  errors,
  onBack,
  onNext,
  onSubmit,
}: ApplyFormProps) {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-3xl mx-auto">
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-foreground mb-2">JCEP Application</h1>
          <p className="text-muted-foreground">{published.heading}</p>
        </div>

        <div className="mb-8">
          <div className="flex justify-between items-center mb-2">
            <span className="text-sm font-medium text-foreground">
              Step {currentStep} of {TOTAL_STEPS}
            </span>
            <span className="text-sm text-muted-foreground">{Math.round(progressPercentage)}%</span>
          </div>
          <Progress value={progressPercentage} className="h-2" />
        </div>

        <Card className="p-6">
          {currentStep === 1 && (
            <StepOne
              published={published}
              formData={formData}
              setFormData={setFormData}
              errors={errors}
            />
          )}
          {currentStep === 2 && (
            <StepTwo formData={formData} setFormData={setFormData} errors={errors} />
          )}
          {currentStep === 3 && (
            <StepThree
              ageGroups={ageGroups}
              formData={formData}
              setFormData={setFormData}
              errors={errors}
            />
          )}
          {currentStep === 4 && <StepFour formData={formData} />}

          <WizardNavigation
            currentStep={currentStep}
            isSubmitting={isSubmitting}
            onBack={onBack}
            onNext={onNext}
            onSubmit={onSubmit}
          />
        </Card>
      </div>
    </div>
  );
}

function ApplicationSuccessCard({ memberId }: { memberId: string | null }) {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-2xl mx-auto">
        <Card className="p-8">
          <div className="text-center space-y-6">
            <CheckCircle2 className="w-16 h-16 text-green-600 dark:text-green-400 mx-auto" />
            <h1 className="text-3xl font-bold text-foreground">Application Submitted!</h1>
            <p className="text-muted-foreground">
              Thank you for applying to the Junior Commander Exposure Programme. We have received
              your application and will be in touch soon.
            </p>
            {memberId && (
              <p className="text-sm text-muted-foreground">
                Your member ID is{' '}
                <span className="font-mono text-xs font-bold tracking-wide tabular-nums text-foreground">
                  {memberId}
                </span>
              </p>
            )}
            <div className="pt-4">
              <Link href="/">
                <Button>Return to Home</Button>
              </Link>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

interface PublishedFormGateProps {
  formError: string | null;
  isReady: boolean;
  published: ProgrammeCopy | null;
  children: (published: ProgrammeCopy) => ReactNode;
}

function PublishedFormGate({ formError, isReady, published, children }: PublishedFormGateProps) {
  if (formError !== null) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-3xl mx-auto">
          <div className="mb-6">
            <h1 className="text-3xl font-bold text-foreground mb-2">JCEP Application</h1>
          </div>
          <Card className="p-6">
            <p className="text-muted-foreground">{formError}</p>
          </Card>
        </div>
      </div>
    );
  }
  if (!isReady || published === null) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-3xl mx-auto">
          <div className="mb-6">
            <h1 className="text-3xl font-bold text-foreground mb-2">JCEP Application</h1>
          </div>
          <Card className="p-6">
            <p className="text-muted-foreground">Loading application form...</p>
          </Card>
        </div>
      </div>
    );
  }
  return <>{children(published)}</>;
}

export default function ApplyPage() {
  const [currentStep, setCurrentStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [memberId, setMemberId] = useState<string | null>(null);
  const submitApplication = useMutation(api.jcepApplications.submitApplication);
  const [sessionId] = useSessionId();
  const ageGroups = useAgeGroupOptions();
  const { pinned, published, isUnavailable } = usePinnedProgrammeContent();

  const [formData, setFormData] = useState<FormData>({
    acknowledgedMottoAndPledge: false,
    fullName: '',
    contactNumber: '',
    ageGroupChoice1: '',
    reasonForChoice1: '',
    ageGroupChoice2: '',
    reasonForChoice2: '',
  });

  const [errors, setErrors] = useState<FormErrors>({});

  const progressPercentage = (currentStep / TOTAL_STEPS) * 100;

  const validateStep = (step: number): boolean => {
    const newErrors: FormErrors = {};

    if (step === 1) {
      if (!formData.acknowledgedMottoAndPledge) {
        newErrors.acknowledgedMottoAndPledge =
          'You must acknowledge the Royal Rangers Motto, Pledge, and Code';
      }
    }

    if (step === 2) {
      if (!formData.fullName.trim()) {
        newErrors.fullName = 'Full name is required';
      }
      if (!formData.contactNumber.trim()) {
        newErrors.contactNumber = 'Contact number is required';
      }
    }

    if (step === 3) {
      if (!formData.ageGroupChoice1) {
        newErrors.ageGroupChoice1 = 'Age group choice 1 is required';
      }
      if (!formData.reasonForChoice1.trim()) {
        newErrors.reasonForChoice1 = 'Reason for choice 1 is required';
      }
      if (formData.ageGroupChoice2 && !formData.reasonForChoice2.trim()) {
        newErrors.reasonForChoice2 = 'Reason is required when age group choice 2 is selected';
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = () => {
    if (validateStep(currentStep)) {
      setCurrentStep((prev) => Math.min(prev + 1, TOTAL_STEPS));
    } else {
      toast.error('Please fix the errors before continuing');
    }
  };

  const handleBack = () => {
    setCurrentStep((prev) => Math.max(prev - 1, 1));
    setErrors({});
  };

  const handleSubmit = async () => {
    if (pinned === null) return;
    if (!validateStep(3)) {
      toast.error('Please fix the errors before submitting');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await submitApplication({
        sessionId: sessionId || undefined, // Pass session ID to associate logged-in user
        fullName: formData.fullName,
        contactNumber: formData.contactNumber,
        ageGroupChoice1: formData.ageGroupChoice1 as AgeGroup,
        reasonForChoice1: formData.reasonForChoice1,
        ageGroupChoice2: formData.ageGroupChoice2 || undefined,
        reasonForChoice2: formData.reasonForChoice2 || undefined,
        acknowledgedMottoAndPledge: formData.acknowledgedMottoAndPledge,
        programmeContentGeneration: pinned.generation,
      });
      setMemberId(result.memberId);
      setIsSuccess(true);
      toast.success('Application submitted successfully!');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to submit application');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formError = ageGroups.error !== null || isUnavailable ? FORM_UNAVAILABLE_MESSAGE : null;

  return (
    <PublishedFormGate formError={formError} isReady={ageGroups.isReady} published={published}>
      {(content) =>
        isSuccess ? (
          <ApplicationSuccessCard memberId={memberId} />
        ) : (
          <ApplyForm
            published={content}
            ageGroups={ageGroups}
            currentStep={currentStep}
            progressPercentage={progressPercentage}
            isSubmitting={isSubmitting}
            formData={formData}
            setFormData={setFormData}
            errors={errors}
            onBack={handleBack}
            onNext={handleNext}
            onSubmit={handleSubmit}
          />
        )
      }
    </PublishedFormGate>
  );
}
