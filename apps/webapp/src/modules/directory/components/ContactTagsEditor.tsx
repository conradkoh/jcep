'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';

import { useContactTagWrites } from '../hooks/useDirectory';
import type { ContactRecord } from '../types';
import { AddContactTagDialog } from './AddContactTagDialog';
import { ContactTagsCard } from './ContactRecordCards';
import { activeBatchYears, formatTagNamespace, tagErrorMessage, type TagView } from '../utils/tags';

export interface ContactTagsEditorProps {
  memberId: string;
  tags: ContactRecord['tags'];
  legacyCandidateId: ContactRecord['legacyCandidateId'];
  status: ContactRecord['status'];
}

/**
 * The Tags card with its writes. An active contact may add and remove; an archived contact
 * may remove only; a merged contact may do neither.
 */
export function ContactTagsEditor({
  memberId,
  tags,
  legacyCandidateId,
  status,
}: ContactTagsEditorProps) {
  const { addContactTag, removeContactTag } = useContactTagWrites();
  const [pendingValue, setPendingValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const activeGroupRef = useRef<HTMLSpanElement>(null);

  const canAdd = status === 'active';
  const canRemove = status !== 'merged';

  const restore = async (tag: TagView) => {
    const label = `${formatTagNamespace(tag.namespace)} ${tag.value}`;
    try {
      await addContactTag({ contact: memberId, tag: `${tag.namespace}:${tag.value}` });
      toast.success(`${label} restored`);
    } catch (cause) {
      toast.error(tagErrorMessage(cause, `${label} was not restored.`));
    }
  };

  const remove = async (tag: TagView) => {
    const label = `${formatTagNamespace(tag.namespace)} ${tag.value}`;
    setPendingValue(tag.value);
    setError(null);
    try {
      await removeContactTag({ contact: memberId, tag: `${tag.namespace}:${tag.value}` });
      toast.success(
        `${label} removed`,
        canAdd ? { action: { label: 'Undo', onClick: () => void restore(tag) } } : undefined
      );
      if (canAdd) addButtonRef.current?.focus();
      else activeGroupRef.current?.focus();
    } catch (cause) {
      setError(tagErrorMessage(cause, `${label} was not removed.`));
    } finally {
      setPendingValue(null);
    }
  };

  return (
    <ContactTagsCard
      tags={tags}
      legacyCandidateId={legacyCandidateId}
      onRemove={canRemove ? (tag) => void remove(tag) : undefined}
      pendingValue={pendingValue}
      error={error}
      note={status === 'archived' ? 'Archived contacts cannot receive new tags.' : null}
      activeGroupRef={activeGroupRef}
      addAction={
        <AddContactTagDialog
          memberId={memberId}
          heldValues={activeBatchYears(tags)}
          disabled={!canAdd}
          triggerRef={addButtonRef}
        />
      }
    />
  );
}
