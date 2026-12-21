'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { useTokenContactPicker } from '../../hooks/useTokenContactPicker';
import type { ContactFieldCreate, ContactFieldRole, ContactFieldSaveResult } from '../../types';
import {
  ACCESS_LINK_INVALID_MESSAGE,
  FORM_SUBMITTED_MESSAGE,
  contactSaveErrorMessage,
  type ContactRefusal,
} from '../../utils/contactSaveError';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  FixedSizeDialog,
  FixedSizeDialogActions,
  FixedSizeDialogContent,
  FixedSizeDialogDescription,
  FixedSizeDialogTitle,
} from '@/components/ui/fixed-size-dialog';
import {
  ContactForm,
  EMPTY_CONTACT_FORM,
  validateContactFormValues,
  type ContactFieldErrors,
} from '@/modules/directory/components/ContactForm';
import { ContactPicker } from '@/modules/directory/components/ContactPicker';
import type { ContactFormValues, ContactPickerRow } from '@/modules/directory/types';

export interface FormContactPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role: ContactFieldRole;
  currentName: string;
  currentLinked: boolean;
  /** Token route: search the public token options endpoint and offer no create action. */
  accessToken?: string | null;
  onLink: (contactId: Id<'contacts'>) => Promise<void>;
  onCreateAndLink: (draft: ContactFieldCreate) => Promise<ContactFieldSaveResult>;
  onCreated: (result: ContactFieldSaveResult) => void;
}

/** The token no-match copy (PRD R8). The holder cannot save typed text and cannot create. */
function tokenNoMatchMessage(term: string): string {
  return `No contact matches “${term}”. Only a signed-in editor can add a new contact. Check the spelling or ask an administrator to add the contact.`;
}

function buildCreateDraft(values: ContactFormValues): ContactFieldCreate {
  const phone = values.phone.trim();
  const email = values.email.trim();
  const birthYear = values.birthYear.trim();
  return {
    displayName: values.displayName.trim(),
    ...(phone === '' ? {} : { phone }),
    ...(email === '' ? {} : { email }),
    ...(birthYear === '' ? {} : { birthYear: Number(birthYear) }),
  };
}

// fallow-ignore-next-line complexity
export function FormContactPickerDialog({
  open,
  onOpenChange,
  role,
  currentName,
  currentLinked,
  accessToken = null,
  onLink,
  onCreateAndLink,
  onCreated,
}: FormContactPickerDialogProps) {
  const [view, setView] = useState<'search' | 'create'>('search');
  const [term, setTerm] = useState('');
  const [selected, setSelected] = useState<ContactPickerRow | null>(null);
  const [createValues, setCreateValues] = useState<ContactFormValues>(EMPTY_CONTACT_FORM);
  const [fieldErrors, setFieldErrors] = useState<ContactFieldErrors>({});
  const [refusal, setRefusal] = useState<ContactRefusal | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const tokenMode = Boolean(accessToken);
  const roleLabel = role === 'buddy' ? 'Buddy' : 'Junior Commander';
  const mode = role === 'buddy' ? 'commander' : 'directory';
  const isCreate = !tokenMode && view === 'create';

  const tokenSearch = useTokenContactPicker(tokenMode ? (accessToken ?? null) : null, role, term);
  const tokenRefusal: ContactRefusal | null =
    tokenMode && tokenSearch.refusal === 'invalid_token'
      ? { kind: 'reload', message: ACCESS_LINK_INVALID_MESSAGE }
      : tokenMode && tokenSearch.refusal === 'form_submitted'
        ? { kind: 'reload', message: FORM_SUBMITTED_MESSAGE }
        : null;
  const activeRefusal = tokenRefusal ?? refusal;

  useEffect(() => {
    if (open) return;
    setView('search');
    setTerm('');
    setSelected(null);
    setCreateValues(EMPTY_CONTACT_FORM);
    setFieldErrors({});
    setRefusal(null);
    setIsSaving(false);
  }, [open]);

  const fail = (cause: unknown, phase: 'link' | 'create') => {
    setRefusal(contactSaveErrorMessage(cause, phase));
  };

  const saveSelected = async () => {
    if (selected === null) return;
    setIsSaving(true);
    setRefusal(null);
    try {
      await onLink(selected.contactId);
      toast.success(`${roleLabel} linked to ${selected.memberId}`);
      onOpenChange(false);
    } catch (cause) {
      fail(cause, 'link');
    } finally {
      setIsSaving(false);
    }
  };

  const create = async () => {
    const errors = validateContactFormValues(createValues);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setIsSaving(true);
    setRefusal(null);
    const draft = buildCreateDraft(createValues);
    try {
      const result = await onCreateAndLink(draft);
      toast.success(`${roleLabel} linked to ${result.memberId}`);
      onCreated(result);
      onOpenChange(false);
    } catch (cause) {
      fail(cause, 'create');
    } finally {
      setIsSaving(false);
    }
  };

  const title = isCreate
    ? role === 'buddy'
      ? 'Create commander contact'
      : 'Create contact'
    : `Edit ${roleLabel}`;
  const description = isCreate
    ? role === 'buddy'
      ? 'This contact gets the Commander role. It links to the Buddy field in the same save.'
      : 'This contact links to the Junior Commander field in the same save.'
    : tokenMode
      ? role === 'buddy'
        ? 'Search active commander contacts.'
        : 'Search active contacts.'
      : role === 'buddy'
        ? 'Search active commander contacts, or create one from the name you type.'
        : 'Search active contacts, or create one from the name you type.';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!isSaving) onOpenChange(next);
      }}
    >
      <FixedSizeDialog
        showCloseButton={activeRefusal?.kind !== 'reload'}
        className="sm:h-[min(85vh,36rem)] sm:max-h-[36rem] sm:w-[32rem] sm:max-w-[32rem]"
      >
        <FixedSizeDialogTitle>{title}</FixedSizeDialogTitle>
        <FixedSizeDialogDescription>{description}</FixedSizeDialogDescription>
        <FixedSizeDialogContent className="space-y-4">
          {activeRefusal !== null && (
            <Alert variant="destructive">
              <AlertDescription>{activeRefusal.message}</AlertDescription>
            </Alert>
          )}
          {!isCreate && (
            <>
              <p className="truncate text-xs text-muted-foreground">
                {currentLinked ? `Current: ${currentName}` : `Current: ${currentName} · Not linked`}
              </p>
              {tokenRefusal === null && (
                <ContactPicker
                  mode={mode}
                  value={selected}
                  onChange={setSelected}
                  term={term}
                  onTermChange={setTerm}
                  {...(tokenMode
                    ? {
                        search: tokenSearch,
                        noMatchMessage: tokenNoMatchMessage,
                      }
                    : {
                        onCreateFromTerm: (value: string) => {
                          setCreateValues({ ...EMPTY_CONTACT_FORM, displayName: value });
                          setFieldErrors({});
                          setRefusal(null);
                          setView('create');
                        },
                      })}
                  placeholder="Search by name, member ID, phone or email"
                  autoFocus
                />
              )}
            </>
          )}
          {isCreate && (
            <ContactForm
              mode="create"
              values={createValues}
              onChange={(patch) => setCreateValues((previous) => ({ ...previous, ...patch }))}
              fieldErrors={fieldErrors}
              disabled={isSaving}
              hideCommanderRoleToggle
            />
          )}
        </FixedSizeDialogContent>
        <FixedSizeDialogActions>
          {activeRefusal?.kind === 'reload' ? (
            <Button onClick={() => onOpenChange(false)}>Close</Button>
          ) : isCreate ? (
            <>
              <Button
                variant="outline"
                disabled={isSaving}
                onClick={() => {
                  setRefusal(null);
                  setView('search');
                }}
              >
                Back to search
              </Button>
              <Button onClick={() => void create()} disabled={isSaving}>
                {isSaving ? 'Creating…' : 'Create and link'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={isSaving} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button onClick={() => void saveSelected()} disabled={isSaving || selected === null}>
                {isSaving ? 'Saving…' : 'Save'}
              </Button>
            </>
          )}
        </FixedSizeDialogActions>
      </FixedSizeDialog>
    </Dialog>
  );
}
