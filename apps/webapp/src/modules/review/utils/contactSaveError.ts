export interface ContactRefusal {
  kind: 'retry' | 'reload';
  message: string;
}

/** Map a refusal to plain-language copy. Message substrings match the server contract. */
// fallow-ignore-next-line complexity
export function contactSaveErrorMessage(cause: unknown, phase: 'link' | 'create'): ContactRefusal {
  const data = (cause as { data?: { code?: string; message?: string } } | null)?.data;
  const code = data?.code ?? '';
  const message = data?.message ?? (cause instanceof Error ? cause.message : '');

  if (code === 'CONFLICT' && message.includes('Form link changed')) {
    return {
      kind: 'reload',
      message:
        'The contact link changed since you opened this field. Close the dialog and open the field again.',
    };
  }
  if (code === 'CONFLICT' && message.includes('Form was submitted')) {
    return { kind: 'reload', message: 'This form was submitted. The name cannot change.' };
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
