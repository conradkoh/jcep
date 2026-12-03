'use client';

import { useAgeGroupOptions } from '../hooks/useAgeGroupOptions';
import type { AgeGroup } from '../types';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface AgeGroupSelectProps {
  value: AgeGroup | '';
  onValueChange: (value: AgeGroup) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

export function AgeGroupSelect({
  value,
  onValueChange,
  placeholder = 'Select age group',
  className,
  disabled,
}: AgeGroupSelectProps) {
  const { options, isReady } = useAgeGroupOptions();
  return (
    <Select
      value={value}
      onValueChange={(v) => onValueChange(v as AgeGroup)}
      disabled={disabled || !isReady}
    >
      <SelectTrigger className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.code} value={option.code}>
            {option.reviewLabel}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
