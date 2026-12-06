'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { DIRECTORY_MANAGE_PERMISSION, RequirePermission } from '@/application/auth';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { RequireLogin } from '@/modules/auth/RequireLogin';
import {
  ContactForm,
  contactPatchFromValues,
  validateContactFormValues,
  type ContactFieldErrors,
} from '@/modules/directory/components/ContactForm';
import { MemberId } from '@/modules/directory/components/DirectoryPrimitives';
import {
  DirectoryAccessDenied,
  DirectoryNotFoundCard,
} from '@/modules/directory/components/DirectoryStateCards';
import { useContactRecord, useContactWrites } from '@/modules/directory/hooks/useDirectory';
import type { ContactFormValues } from '@/modules/directory/types';

function EditContactPageContent({ memberId }: { memberId: string }) {
  const router = useRouter();
  const { record, isLoading } = useContactRecord(memberId);
  const { updateContact } = useContactWrites();
  const [values, setValues] = useState<ContactFormValues>({
    displayName: '',
    phone: '',
    email: '',
    birthYear: '',
    asCommander: false,
  });
  const [seeded, setSeeded] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<ContactFieldErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [duplicates, setDuplicates] = useState<{ memberId: string; reasons: string[] }[]>([]);

  useEffect(() => {
    if (seeded || record === null || record === undefined) return;
    setValues({
      displayName: record.displayName,
      phone: record.phoneDisplay ?? '',
      email: record.email ?? '',
      birthYear: record.birthYear === null ? '' : String(record.birthYear),
      asCommander: false,
    });
    setSeeded(true);
  }, [seeded, record]);

  if (isLoading) {
    return (
      <div className="container mx-auto max-w-2xl space-y-6 px-4 py-6 lg:p-6">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-32 w-full" />
        ))}
      </div>
    );
  }
  if (record === null || record === undefined) return <DirectoryNotFoundCard memberId={memberId} />;

  const submit = async () => {
    const errors = validateContactFormValues(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const patch = contactPatchFromValues(record, values);
    if (Object.keys(patch).length === 0) {
      toast('No changes to save');
      return;
    }
    setIsSaving(true);
    try {
      const result = await updateContact({ contact: memberId, ...patch });
      const matches = result.possibleDuplicates ?? [];
      if (matches.length > 0) {
        setDuplicates(matches);
        toast.success('Contact updated. Check the possible duplicate below.');
        return;
      }
      toast.success('Contact updated');
      router.push(`/app/contacts/${memberId}`);
    } catch {
      setFieldErrors({ displayName: 'The contact was not saved. Try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="container mx-auto max-w-2xl space-y-6 px-4 py-6 lg:p-6">
      <Link
        href={`/app/contacts/${memberId}`}
        className={buttonVariants({ variant: 'ghost', size: 'sm' })}
      >
        {`Back to ${memberId}`}
      </Link>
      <h1 className="text-2xl font-bold text-foreground">Edit contact</h1>

      {duplicates.length > 0 && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
          <AlertTitle>Possible duplicate</AlertTitle>
          <AlertDescription className="space-y-2">
            {duplicates.map((match) => (
              <p key={match.memberId} className="flex flex-wrap items-center gap-2">
                <MemberId memberId={match.memberId} link />
                <span>{match.reasons.join(', ')}</span>
              </p>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push(`/app/contacts/${memberId}`)}
            >
              {`Back to ${memberId}`}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <Card className="p-4 lg:p-6">
        <ContactForm
          mode="edit"
          values={values}
          onChange={(patch) => setValues((previous) => ({ ...previous, ...patch }))}
          fieldErrors={fieldErrors}
          disabled={isSaving}
        />
        <div className="mt-6 flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => router.push(`/app/contacts/${memberId}`)}
            disabled={isSaving}
          >
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </Card>
    </div>
  );
}

export default function EditContactPage({ params }: { params: Promise<{ memberId: string }> }) {
  const { memberId } = use(params);
  return (
    <RequireLogin>
      <RequirePermission
        permission={DIRECTORY_MANAGE_PERMISSION}
        fallback={<DirectoryAccessDenied />}
      >
        <EditContactPageContent memberId={memberId} />
      </RequirePermission>
    </RequireLogin>
  );
}
