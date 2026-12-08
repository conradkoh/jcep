'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import type { DuplicateMatch } from '@workspace/backend/convex/directory/store';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

import { useContactWrites } from '../hooks/useDirectory';
import type { ContactFormValues } from '../types';
import {
  ContactForm,
  EMPTY_CONTACT_FORM,
  validateContactFormValues,
  type ContactFieldErrors,
} from './ContactForm';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface CreatedContact {
  contactId: Id<'contacts'>;
  memberId: string;
  possibleDuplicates: DuplicateMatch[];
}

export interface CreateContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName?: string;
  asCommanderDefault?: boolean;
  onCreated?: (created: CreatedContact) => void;
  title?: string;
}

/** Create with the duplicate warning. A duplicate never blocks the save and never merges. */
export function CreateContactDialog({
  open,
  onOpenChange,
  initialName,
  asCommanderDefault = false,
  onCreated,
  title = 'Create Contact',
}: CreateContactDialogProps) {
  const router = useRouter();
  const { createContact } = useContactWrites();
  const [values, setValues] = useState<ContactFormValues>({
    ...EMPTY_CONTACT_FORM,
    displayName: initialName ?? '',
    asCommander: asCommanderDefault,
  });
  const [fieldErrors, setFieldErrors] = useState<ContactFieldErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [created, setCreated] = useState<CreatedContact | null>(null);

  const reset = () => {
    setValues({
      ...EMPTY_CONTACT_FORM,
      displayName: initialName ?? '',
      asCommander: asCommanderDefault,
    });
    setFieldErrors({});
    setCreated(null);
  };

  const close = () => {
    reset();
    onOpenChange(false);
  };

  const submit = async () => {
    const errors = validateContactFormValues(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setIsSaving(true);
    try {
      const result = await createContact({
        displayName: values.displayName.trim(),
        phone: values.phone.trim() === '' ? undefined : values.phone.trim(),
        email: values.email.trim() === '' ? undefined : values.email.trim(),
        birthYear: values.birthYear.trim() === '' ? undefined : Number(values.birthYear.trim()),
        asCommander: values.asCommander,
      });
      onCreated?.(result);
      if (result.possibleDuplicates.length === 0) {
        toast.success(`Contact ${result.memberId} created`);
        close();
        return;
      }
      setCreated(result);
    } catch {
      setFieldErrors({ displayName: 'The contact was not saved. Try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{created === null ? title : 'Possible duplicate'}</DialogTitle>
          <DialogDescription>
            {created === null
              ? 'A display name is enough. Phone, email, and birth year are optional.'
              : `${created.memberId} was saved. These contacts share a name, phone, or email.`}
          </DialogDescription>
        </DialogHeader>

        {created === null ? (
          <ContactForm
            mode="create"
            values={values}
            onChange={(patch) => setValues((previous) => ({ ...previous, ...patch }))}
            fieldErrors={fieldErrors}
            disabled={isSaving}
          />
        ) : (
          <div className="space-y-4">
            <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
              <AlertTitle>Check these contacts before you plan work</AlertTitle>
              <AlertDescription>
                The new contact stays separate until an admin merges it.
              </AlertDescription>
            </Alert>
            <ul className="space-y-2">
              {created.possibleDuplicates.map((match) => (
                <li
                  key={match.contactId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
                >
                  <span className="min-w-0 space-y-1">
                    <span className="block text-sm font-medium text-foreground">
                      {match.memberId}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {match.reasons.join(', ')}
                    </span>
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      close();
                      router.push(`/app/contacts/${created.memberId}?merge=${match.memberId}`);
                    }}
                  >
                    Compare and merge
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <DialogFooter>
          {created === null ? (
            <>
              <Button variant="outline" onClick={close} disabled={isSaving}>
                Cancel
              </Button>
              <Button onClick={submit} disabled={isSaving}>
                {isSaving ? 'Saving…' : 'Create Contact'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={close}>
                Close
              </Button>
              <Link
                href={`/app/contacts/${created.memberId}`}
                className={buttonVariants({ variant: 'default' })}
                onClick={close}
              >
                {`Open ${created.memberId}`}
              </Link>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
