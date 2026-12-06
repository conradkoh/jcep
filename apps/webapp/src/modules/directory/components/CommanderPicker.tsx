'use client';

import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import { useContactWrites } from '../hooks/useDirectory';
import type { ContactPickerRow, ContactFormValues } from '../types';
import {
  ContactForm,
  EMPTY_CONTACT_FORM,
  validateContactFormValues,
  type ContactFieldErrors,
} from './ContactForm';
import { ContactPicker } from './ContactPicker';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export interface CommanderPickerProps {
  value: ContactPickerRow | null;
  onChange: (row: ContactPickerRow | null) => void;
}

/**
 * One commander picker for the review-form generate dialog. Create stays an in-place view
 * switch, because the design forbids a dialog inside a dialog. A new contact is always created
 * with `asCommander: true`, so the created contact satisfies the buddy rule immediately.
 */
export function CommanderPicker({ value, onChange }: CommanderPickerProps) {
  const { createContact } = useContactWrites();
  const [view, setView] = useState<'search' | 'create'>('search');
  const [values, setValues] = useState<ContactFormValues>({
    ...EMPTY_CONTACT_FORM,
    asCommander: true,
  });
  const [fieldErrors, setFieldErrors] = useState<ContactFieldErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [duplicateMemberId, setDuplicateMemberId] = useState<string | null>(null);

  const submit = async () => {
    const errors = validateContactFormValues(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setIsSaving(true);
    setDuplicateMemberId(null);
    try {
      const created = await createContact({
        displayName: values.displayName.trim(),
        phone: values.phone.trim() === '' ? undefined : values.phone.trim(),
        email: values.email.trim() === '' ? undefined : values.email.trim(),
        birthYear: values.birthYear.trim() === '' ? undefined : Number(values.birthYear),
        asCommander: true,
      });
      onChange({
        contactId: created.contactId,
        memberId: created.memberId,
        displayName: values.displayName.trim(),
        stage: 'commander',
        phoneLast4: null,
        birthYear: null,
      });
      setDuplicateMemberId(created.possibleDuplicates[0]?.memberId ?? null);
      setView('search');
      setValues({ ...EMPTY_CONTACT_FORM, asCommander: true });
      toast.success(`Commander ${created.memberId} created`);
    } catch {
      setFieldErrors({ displayName: 'The contact was not saved. Try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  if (view === 'create') {
    return (
      <div className="space-y-4">
        <ContactForm
          mode="create"
          values={values}
          onChange={(patch) => setValues((previous) => ({ ...previous, ...patch }))}
          fieldErrors={fieldErrors}
          disabled={isSaving}
        />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setView('search')}>
            Back to search
          </Button>
          <Button onClick={() => void submit()} disabled={isSaving}>
            {isSaving ? 'Creating…' : 'Create and select'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {duplicateMemberId !== null && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span>{`This contact may duplicate ${duplicateMemberId}.`}</span>
            <Link href={`/app/contacts/${duplicateMemberId}`} className="underline">
              Open record
            </Link>
          </AlertDescription>
        </Alert>
      )}
      <ContactPicker
        mode="commander"
        value={value}
        onChange={onChange}
        allowCreateCommander
        onCreateCommander={() => setView('create')}
      />
    </div>
  );
}
