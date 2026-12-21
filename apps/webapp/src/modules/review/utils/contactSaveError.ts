import type { ContactOptionRefusal } from '@workspace/backend/convex/reviewForms';

export interface ContactRefusal {
  kind: 'retry' | 'reload';
  message: string;
}

const FORM_SUBMITTED_MESSAGE = 'This form was submitted. The name cannot change.';
const ACCESS_LINK_INVALID_MESSAGE =
  'This access link is invalid or has expired. Please contact your administrator for a new link.';

/** One copy per token search refusal. A new backend refusal fails to compile until mapped. */
const TOKEN_SEARCH_REFUSAL_MESSAGES: Record<ContactOptionRefusal, string> = {
  invalid_token: ACCESS_LINK_INVALID_MESSAGE,
  form_submitted: FORM_SUBMITTED_MESSAGE,
};

/** Map a token search refusal to the reload refusal copy. No refusal is null. */
export function tokenSearchRefusal(refusal: ContactOptionRefusal | null): ContactRefusal | null {
  if (refusal === null) return null;
  return { kind: 'reload', message: TOKEN_SEARCH_REFUSAL_MESSAGES[refusal] };
}

/** Gate an unknown thrown value into a keyed record; a non-object is null. */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null) return null;
  // The guard above proves an object; the assertion adds the index signature.
  return value as Record<string, unknown>;
}

/** Read one text field; a missing or non-text field is null. */
function readTextField(data: Record<string, unknown> | null, key: string): string | null {
  const field = data?.[key];
  return typeof field === 'string' ? field : null;
}

/** Map a refusal to plain-language copy. Message substrings match the server contract. */
// fallow-ignore-next-line complexity
export function contactSaveErrorMessage(cause: unknown, phase: 'link' | 'create'): ContactRefusal {
  // A Convex refusal carries `{ data: { code, message } }`. Read it without trusting the shape.
  const data = asRecord(asRecord(cause)?.data);
  const code = readTextField(data, 'code') ?? '';
  const message = readTextField(data, 'message') ?? (cause instanceof Error ? cause.message : '');

  if (code === 'CONFLICT' && message.includes('Form link changed')) {
    return {
      kind: 'reload',
      message:
        'The contact link changed since you opened this field. Close the dialog and open the field again.',
    };
  }
  if (code === 'CONFLICT' && message.includes('Form was submitted')) {
    return { kind: 'reload', message: FORM_SUBMITTED_MESSAGE };
  }
  if (message.includes('Access link is invalid or has expired')) {
    return { kind: 'reload', message: ACCESS_LINK_INVALID_MESSAGE };
  }
  if (message.includes('Contact is archived')) {
    return { kind: 'retry', message: 'This contact is archived. Choose another contact.' };
  }
  if (message.includes('Contact was merged')) {
    return { kind: 'retry', message: 'This contact was merged. Choose another contact.' };
  }
  if (message.includes('Buddy must be a commander contact')) {
    return {
      kind: 'retry',
      message: 'This contact is not a commander. Choose a commander contact.',
    };
  }
  if (code === 'CONFLICT' && message.includes('Contact with this name already exists')) {
    return {
      kind: 'retry',
      message: 'A contact with this name already exists. Select it from the search.',
    };
  }
  if (code === 'FORBIDDEN') {
    return { kind: 'reload', message: 'You do not have permission to change this name.' };
  }
  return {
    kind: 'retry',
    message:
      phase === 'create'
        ? 'The contact was not created. The form is unchanged. Try again.'
        : 'The link was not saved. Try again.',
  };
}
