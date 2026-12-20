'use client';

import type { ContactFormValues, ContactRecord } from '../types';

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type ContactFieldErrors = Partial<Record<keyof ContactFormValues, string>>;

export const EMPTY_CONTACT_FORM: ContactFormValues = {
  displayName: '',
  phone: '',
  email: '',
  birthYear: '',
  asCommander: false,
};

/** Client validation. The server validates again; this keeps a bad value off the wire. */
export function validateContactFormValues(values: ContactFormValues): ContactFieldErrors {
  const errors: ContactFieldErrors = {};
  const name = values.displayName.trim();
  if (name === '') errors.displayName = 'Enter a display name.';
  else if (name.length > 160) errors.displayName = 'Use 160 characters or fewer.';
  const email = values.email.trim();
  if (email !== '' && !email.includes('@')) errors.email = 'Enter an email address.';
  const birthYear = values.birthYear.trim();
  if (birthYear !== '') {
    const year = Number(birthYear);
    if (!Number.isInteger(year) || year < 1900 || year > 2200) {
      errors.birthYear = 'Enter a year between 1900 and 2200.';
    }
  }
  return errors;
}

/** The `updateContact` patch: only the fields that changed. An empty value clears the field. */
export interface ContactUpdatePatch {
  displayName?: string;
  phone?: string | null;
  email?: string | null;
  birthYear?: number | null;
}

export function contactPatchFromValues(
  initial: ContactRecord,
  values: ContactFormValues
): ContactUpdatePatch {
  const patch: ContactUpdatePatch = {};
  const name = values.displayName.trim();
  if (name !== initial.displayName) patch.displayName = name;
  const phone = values.phone.trim();
  if (phone !== (initial.phoneDisplay ?? '')) patch.phone = phone === '' ? null : phone;
  const email = values.email.trim();
  if (email !== (initial.email ?? '')) patch.email = email === '' ? null : email;
  const birthYear = values.birthYear.trim();
  const initialBirthYear = initial.birthYear === null ? '' : String(initial.birthYear);
  if (birthYear !== initialBirthYear) patch.birthYear = birthYear === '' ? null : Number(birthYear);
  return patch;
}

export interface ContactFormProps {
  mode: 'create' | 'edit';
  values: ContactFormValues;
  onChange: (patch: Partial<ContactFormValues>) => void;
  fieldErrors: ContactFieldErrors;
  disabled?: boolean;
  /** The caller fixes the created role; hide the Commander role checkbox. */
  hideCommanderRoleToggle?: boolean;
}

/** The four fields, the helper text, and the create-only commander checkbox. */
export function ContactForm({
  mode,
  values,
  onChange,
  fieldErrors,
  disabled,
  hideCommanderRoleToggle,
}: ContactFormProps) {
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="space-y-2">
        <Label htmlFor="contact-name">Display name</Label>
        <Input
          id="contact-name"
          value={values.displayName}
          maxLength={160}
          disabled={disabled}
          aria-invalid={Boolean(fieldErrors.displayName)}
          aria-describedby={fieldErrors.displayName ? 'contact-name-error' : undefined}
          onChange={(event) => onChange({ displayName: event.target.value })}
        />
        {fieldErrors.displayName && (
          <p id="contact-name-error" className="text-xs text-destructive">
            {fieldErrors.displayName}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="contact-phone">Phone</Label>
        <Input
          id="contact-phone"
          type="tel"
          placeholder="9123 4567"
          value={values.phone}
          disabled={disabled}
          aria-invalid={Boolean(fieldErrors.phone)}
          onChange={(event) => onChange({ phone: event.target.value })}
        />
        <p className="text-xs text-muted-foreground">
          Shown in full only on this record. Lists show the last four digits.
        </p>
        {fieldErrors.phone && <p className="text-xs text-destructive">{fieldErrors.phone}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="contact-email">Email</Label>
        <Input
          id="contact-email"
          type="email"
          placeholder="jane@example.com"
          value={values.email}
          disabled={disabled}
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? 'contact-email-error' : undefined}
          onChange={(event) => onChange({ email: event.target.value })}
        />
        {fieldErrors.email && (
          <p id="contact-email-error" className="text-xs text-destructive">
            {fieldErrors.email}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="contact-birth-year">Birth year</Label>
        <Input
          id="contact-birth-year"
          type="number"
          inputMode="numeric"
          placeholder="2001"
          value={values.birthYear}
          disabled={disabled}
          aria-invalid={Boolean(fieldErrors.birthYear)}
          aria-describedby={fieldErrors.birthYear ? 'contact-birth-year-error' : undefined}
          onChange={(event) => onChange({ birthYear: event.target.value })}
        />
        {fieldErrors.birthYear && (
          <p id="contact-birth-year-error" className="text-xs text-destructive">
            {fieldErrors.birthYear}
          </p>
        )}
      </div>

      {mode === 'create' && !hideCommanderRoleToggle && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="contact-commander"
            checked={values.asCommander}
            disabled={disabled}
            onCheckedChange={(checked) => onChange({ asCommander: checked === true })}
          />
          <Label htmlFor="contact-commander">Also add the Commander role</Label>
        </div>
      )}
    </div>
  );
}
