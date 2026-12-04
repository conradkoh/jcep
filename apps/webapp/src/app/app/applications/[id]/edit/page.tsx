'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useSessionMutation, useSessionQuery } from 'convex-helpers/react/sessions';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { APPLICATIONS_MANAGE_PERMISSION, useHasPermission } from '@/application/auth';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { RequireLogin } from '@/modules/auth/RequireLogin';
import {
  ContactNumberField,
  FullNameField,
  ServingPreferencesSection,
} from '@/modules/jcep/components/ApplicationFormFields';
import {
  ApplicationAccessDenied,
  ApplicationLoadingCard,
  ApplicationNotFoundCard,
} from '@/modules/jcep/components/ApplicationStateCards';
import { useAgeGroupOptions } from '@/modules/jcep/hooks/useAgeGroupOptions';
import type { AgeGroup } from '@/modules/jcep/types';

interface FormData {
  fullName: string;
  contactNumber: string;
  ageGroupChoice1: AgeGroup | '';
  reasonForChoice1: string;
  ageGroupChoice2: AgeGroup | '';
  reasonForChoice2: string;
}

function ApplicationEditContent({ applicationId }: { applicationId: Id<'jcepApplications'> }) {
  const router = useRouter();
  const isAdmin = useHasPermission(APPLICATIONS_MANAGE_PERMISSION);
  const ageGroups = useAgeGroupOptions(isAdmin);

  const application = useSessionQuery(
    api.jcepApplications.getApplication,
    isAdmin ? { applicationId } : 'skip'
  );

  const updateMutation = useSessionMutation(api.jcepApplications.updateApplication);

  const [formData, setFormData] = useState<FormData>({
    fullName: '',
    contactNumber: '',
    ageGroupChoice1: '',
    reasonForChoice1: '',
    ageGroupChoice2: '',
    reasonForChoice2: '',
  });

  const [errors, setErrors] = useState<Partial<Record<keyof FormData, string>>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);

  // Initialize form data when application loads
  useEffect(() => {
    if (application && !isInitialized) {
      setFormData({
        fullName: application.fullName,
        contactNumber: application.contactNumber,
        ageGroupChoice1: application.ageGroupChoice1,
        reasonForChoice1: application.reasonForChoice1,
        ageGroupChoice2: application.ageGroupChoice2 || '',
        reasonForChoice2: application.reasonForChoice2 || '',
      });
      setIsInitialized(true);
    }
  }, [application, isInitialized]);

  const validateForm = (): boolean => {
    const newErrors: Partial<Record<keyof FormData, string>> = {};

    if (!formData.fullName.trim()) {
      newErrors.fullName = 'Full name is required';
    }
    if (!formData.contactNumber.trim()) {
      newErrors.contactNumber = 'Contact number is required';
    }
    if (!formData.ageGroupChoice1) {
      newErrors.ageGroupChoice1 = 'Age group choice 1 is required';
    }
    if (!formData.reasonForChoice1.trim()) {
      newErrors.reasonForChoice1 = 'Reason for choice 1 is required';
    }
    if (formData.ageGroupChoice2 && !formData.reasonForChoice2.trim()) {
      newErrors.reasonForChoice2 = 'Reason is required when age group choice 2 is selected';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      toast.error('Please fix the errors before saving');
      return;
    }

    setIsSubmitting(true);
    try {
      await updateMutation({
        applicationId,
        fullName: formData.fullName,
        contactNumber: formData.contactNumber,
        ageGroupChoice1: formData.ageGroupChoice1 as AgeGroup,
        reasonForChoice1: formData.reasonForChoice1,
        ageGroupChoice2: formData.ageGroupChoice2 || undefined,
        reasonForChoice2: formData.reasonForChoice2 || undefined,
      });
      toast.success('Application updated successfully');
      router.push(`/app/applications/${applicationId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update application');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Non-admin users see access denied
  if (!isAdmin) {
    return <ApplicationAccessDenied action="edit" />;
  }

  if (application === undefined) {
    return <ApplicationLoadingCard />;
  }

  if (application === null) {
    return <ApplicationNotFoundCard />;
  }

  if (!ageGroups.isReady) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          <Card className="p-8">
            <div className="text-center">
              <p className="text-muted-foreground">{ageGroups.error ?? 'Loading application...'}</p>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-4xl mx-auto">
        <div className="mb-6">
          <div className="flex items-center gap-4">
            <Link
              href={`/app/applications/${applicationId}`}
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back
            </Link>
            <div>
              <h1 className="text-3xl font-bold text-foreground">Edit Application</h1>
              <p className="text-muted-foreground mt-1">Update the application details</p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="space-y-6">
            {/* Personal Information */}
            <Card className="p-6">
              <h2 className="text-xl font-semibold text-foreground mb-4">Personal Information</h2>
              <div className="space-y-4">
                <FullNameField
                  value={formData.fullName}
                  onChange={(fullName) => setFormData({ ...formData, fullName })}
                  placeholder="Enter full name"
                  error={errors.fullName}
                />
                <ContactNumberField
                  value={formData.contactNumber}
                  onChange={(contactNumber) => setFormData({ ...formData, contactNumber })}
                  placeholder="Enter contact number"
                  error={errors.contactNumber}
                />
              </div>
            </Card>

            {/* Serving Preferences */}
            <Card className="p-6">
              <h2 className="text-xl font-semibold text-foreground mb-4">Serving Preferences</h2>

              <ServingPreferencesSection
                options={ageGroups.options}
                value={formData}
                onChange={(patch) => setFormData({ ...formData, ...patch })}
                errors={errors}
                reasonPlaceholder="Please explain why this age group was chosen..."
                includeNoSecondChoice
              />
            </Card>

            {/* Action Buttons */}
            <div className="flex justify-end gap-4">
              <Link
                href={`/app/applications/${applicationId}`}
                className={buttonVariants({ variant: 'outline' })}
              >
                Cancel
              </Link>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  'Save Changes'
                )}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ApplicationEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  return (
    <RequireLogin>
      <ApplicationEditContent applicationId={id as Id<'jcepApplications'>} />
    </RequireLogin>
  );
}
