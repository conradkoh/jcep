'use client';

import { batchTag } from '@workspace/backend/application/directory/tags';
import { reviewStatuses } from '@workspace/backend/application/review/contract';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { SlidersHorizontal } from 'lucide-react';

import {
  CONTACT_ROLE_OPTION_LABELS,
  CONTACT_STAGE_OPTION_LABELS,
  type ContactFilters,
  type DirectoryFilterValues,
} from '../types';
import { formatReviewStatus, formatRotationPeriod, recentYears } from '../utils/format';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { Rotation } from '@/modules/rotations/types';

/** A `Select` cannot hold an empty string, so "any" is one sentinel and maps to `''`. */
const ANY = '__any__';

function toSelectValue(value: string): string {
  return value === '' ? ANY : value;
}

function fromSelectValue(value: string | null): string {
  if (value === null || value === ANY) return '';
  return value;
}

interface FilterOption {
  value: string;
  label: string;
}

interface FilterSelectProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
}

/** One labelled control. Every filter uses it, so no control drifts. */
function FilterSelect({ id, label, placeholder, value, options, onChange }: FilterSelectProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={toSelectValue(value)}
        onValueChange={(next) => onChange(fromSelectValue(next))}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>{placeholder}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export const STAGE_OPTIONS: FilterOption[] = Object.entries(CONTACT_STAGE_OPTION_LABELS).map(
  ([value, label]) => ({ value, label })
);
const ROLE_OPTIONS: FilterOption[] = Object.entries(CONTACT_ROLE_OPTION_LABELS).map(
  ([value, label]) => ({ value, label })
);
const STATUS_OPTIONS: FilterOption[] = [
  { value: 'archived', label: 'Archived' },
  { value: 'merged', label: 'Merged' },
];
const REVIEW_OPTIONS: FilterOption[] = reviewStatuses.map((status) => ({
  value: status.code,
  label: formatReviewStatus(status.code),
}));
const ACCOUNT_OPTIONS: FilterOption[] = [
  { value: 'linked', label: 'Linked' },
  { value: 'not_linked', label: 'Not linked' },
];

export interface DirectoryFilterControlsProps {
  values: DirectoryFilterValues;
  onChange: (patch: Partial<DirectoryFilterValues>) => void;
  rotations: readonly Rotation[];
}

/** The seven controls. The mobile dialog and the desktop popover render the same component. */
export function DirectoryFilterControls({
  values,
  onChange,
  rotations,
}: DirectoryFilterControlsProps) {
  const rotationOptions: FilterOption[] = rotations.map((rotation) => ({
    value: rotation._id,
    label: formatRotationPeriod(rotation.rotationYear, rotation.rotationQuarter),
  }));
  const yearOptions: FilterOption[] = recentYears(5).map((year) => ({
    value: String(year),
    label: String(year),
  }));

  return (
    <div className="grid grid-cols-1 gap-4">
      <FilterSelect
        id="filter-stage"
        label="Stage"
        placeholder="Any stage"
        value={values.stage}
        options={STAGE_OPTIONS}
        onChange={(value) => onChange({ stage: value })}
      />
      <FilterSelect
        id="filter-status"
        label="Status"
        placeholder="Active"
        value={values.status}
        options={STATUS_OPTIONS}
        onChange={(value) => onChange({ status: value })}
      />
      <FilterSelect
        id="filter-role"
        label="Role"
        placeholder="Any role"
        value={values.role}
        options={ROLE_OPTIONS}
        onChange={(value) => onChange({ role: value })}
      />
      <FilterSelect
        id="filter-year"
        label="Application year"
        placeholder="Any year"
        value={values.applicationYear}
        options={yearOptions}
        onChange={(value) => onChange({ applicationYear: value })}
      />
      <FilterSelect
        id="filter-rotation"
        label="Rotation"
        placeholder="Any rotation"
        value={values.rotationId}
        options={rotationOptions}
        onChange={(value) => onChange({ rotationId: value })}
      />
      <FilterSelect
        id="filter-review"
        label="Review status"
        placeholder="Any review status"
        value={values.reviewStatus}
        options={REVIEW_OPTIONS}
        onChange={(value) => onChange({ reviewStatus: value })}
      />
      <FilterSelect
        id="filter-account"
        label="Account link"
        placeholder="Any account"
        value={values.hasAccount}
        options={ACCOUNT_OPTIONS}
        onChange={(value) => onChange({ hasAccount: value })}
      />
    </div>
  );
}

/** How many filters are active. Stage and status count too. */
export function countActiveFilters(values: DirectoryFilterValues): number {
  return Object.values(values).filter((value) => value !== '').length;
}

/**
 * The filter values become the backend filter object. A blank control sends no filter.
 * `filters.status` left blank means active, which is the backend default.
 */
export function toContactFilters(
  values: DirectoryFilterValues,
  batchYears: readonly string[] = []
): ContactFilters {
  const filters: ContactFilters = {};
  if (values.stage !== '') filters.stage = values.stage as ContactFilters['stage'];
  if (values.status !== '') filters.status = values.status as ContactFilters['status'];
  if (values.role !== '') filters.role = values.role as ContactFilters['role'];
  if (values.applicationYear !== '') filters.applicationYear = Number(values.applicationYear);
  if (values.rotationId !== '') filters.rotationId = values.rotationId as Id<'rotations'>;
  if (values.reviewStatus !== '')
    filters.reviewStatus = values.reviewStatus as ContactFilters['reviewStatus'];
  if (values.hasAccount !== '') filters.hasAccount = values.hasAccount === 'linked';
  if (batchYears.length > 0) filters.tags = batchYears.map((year) => batchTag(Number(year)));
  return filters;
}

export type DirectoryFiltersPopoverProps = DirectoryFilterControlsProps;

/** The secondary filters behind one button. The list page shows it at lg and above. */
export function DirectoryFiltersPopover({
  values,
  onChange,
  rotations,
}: DirectoryFiltersPopoverProps) {
  const activeCount = countActiveFilters(values);
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>
        <SlidersHorizontal className="size-4" />
        <span className="hidden lg:inline">More filters</span>
        <span className="lg:hidden">Filters</span>
        {activeCount > 0 && <Badge variant="secondary">{activeCount}</Badge>}
      </PopoverTrigger>
      <PopoverContent className="w-[320px] p-4">
        <DirectoryFilterControls values={values} onChange={onChange} rotations={rotations} />
      </PopoverContent>
    </Popover>
  );
}
