'use client';

import {
  AdminReviewListingListItem,
  type AdminReviewListingListItemProps,
} from './AdminReviewListingListItem';
import type { ReviewForm } from '../../types';

import { DataList } from '@/components/ui/data-list';

/** The list forwards every item prop except the per-row form. */
export interface AdminReviewListingListProps extends Omit<AdminReviewListingListItemProps, 'form'> {
  forms: ReviewForm[];
}

export function AdminReviewListingList({ forms, ...itemProps }: AdminReviewListingListProps) {
  return (
    <DataList>
      {forms.map((form) => (
        <AdminReviewListingListItem key={form._id} form={form} {...itemProps} />
      ))}
    </DataList>
  );
}
