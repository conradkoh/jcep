import { describe, expect, it } from 'vitest';

import { contactSaveErrorMessage, tokenSearchRefusal } from './contactSaveError';

function refusal(code: string, message: string) {
  return { data: { code, message } };
}

describe('contactSaveErrorMessage', () => {
  it('maps a link conflict to a reload refusal', () => {
    expect(contactSaveErrorMessage(refusal('CONFLICT', 'Form link changed'), 'link')).toEqual({
      kind: 'reload',
      message:
        'The contact link changed since you opened this field. Close the dialog and open the field again.',
    });
  });

  it('maps a submitted refusal to a reload refusal', () => {
    expect(contactSaveErrorMessage(refusal('CONFLICT', 'Form was submitted'), 'link')).toEqual({
      kind: 'reload',
      message: 'This form was submitted. The name cannot change.',
    });
  });

  it('maps an invalid or expired token refusal to a reload refusal', () => {
    expect(
      contactSaveErrorMessage(
        refusal('UNAUTHORIZED', 'Access link is invalid or has expired'),
        'link'
      )
    ).toEqual({
      kind: 'reload',
      message:
        'This access link is invalid or has expired. Please contact your administrator for a new link.',
    });
  });

  it('maps an archived contact to a retry refusal', () => {
    expect(
      contactSaveErrorMessage(refusal('INVALID_INPUT', 'Contact is archived'), 'link')
    ).toEqual({
      kind: 'retry',
      message: 'This contact is archived. Choose another contact.',
    });
  });

  it('maps a merged contact to a retry refusal', () => {
    expect(contactSaveErrorMessage(refusal('INVALID_INPUT', 'Contact was merged'), 'link')).toEqual(
      {
        kind: 'retry',
        message: 'This contact was merged. Choose another contact.',
      }
    );
  });

  it('maps a non-commander buddy to a retry refusal', () => {
    expect(
      contactSaveErrorMessage(refusal('INVALID_INPUT', 'Buddy must be a commander contact'), 'link')
    ).toEqual({
      kind: 'retry',
      message: 'This contact is not a commander. Choose a commander contact.',
    });
  });

  it('maps an exact-name refusal to a retry refusal', () => {
    expect(
      contactSaveErrorMessage(
        refusal('CONFLICT', 'Contact with this name already exists'),
        'create'
      )
    ).toEqual({
      kind: 'retry',
      message: 'A contact with this name already exists. Select it from the search.',
    });
  });

  it('maps a forbidden refusal to a reload refusal', () => {
    expect(
      contactSaveErrorMessage(
        refusal('FORBIDDEN', 'Forbidden: missing permission directory:manage'),
        'link'
      )
    ).toEqual({
      kind: 'reload',
      message: 'You do not have permission to change this name.',
    });
  });

  it('falls back to a link retry message', () => {
    expect(contactSaveErrorMessage(new Error('network'), 'link')).toEqual({
      kind: 'retry',
      message: 'The link was not saved. Try again.',
    });
  });

  it('falls back to a create retry message', () => {
    expect(contactSaveErrorMessage(new Error('network'), 'create')).toEqual({
      kind: 'retry',
      message: 'The contact was not created. The form is unchanged. Try again.',
    });
  });

  it('ignores a refusal payload whose code or message is not text', () => {
    expect(contactSaveErrorMessage({ data: { code: 42, message: null } }, 'link')).toEqual({
      kind: 'retry',
      message: 'The link was not saved. Try again.',
    });
    expect(contactSaveErrorMessage(null, 'link')).toEqual({
      kind: 'retry',
      message: 'The link was not saved. Try again.',
    });
  });
});

describe('tokenSearchRefusal', () => {
  it('maps invalid_token to a reload refusal', () => {
    expect(tokenSearchRefusal('invalid_token')).toEqual({
      kind: 'reload',
      message:
        'This access link is invalid or has expired. Please contact your administrator for a new link.',
    });
  });

  it('maps form_submitted to a reload refusal', () => {
    expect(tokenSearchRefusal('form_submitted')).toEqual({
      kind: 'reload',
      message: 'This form was submitted. The name cannot change.',
    });
  });

  it('returns null when there is no refusal', () => {
    expect(tokenSearchRefusal(null)).toBeNull();
  });
});
