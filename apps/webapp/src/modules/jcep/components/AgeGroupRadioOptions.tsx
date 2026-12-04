'use client';

import type { AgeGroupOption } from '@workspace/backend/application/programme/ageGroups';

import { Label } from '@/components/ui/label';
import { RadioGroupItem } from '@/components/ui/radio-group';

interface AgeGroupRadioOptionsProps {
  /** Ready options in protocol order. */
  options: readonly AgeGroupOption[];
  /** Which choice group the ids belong to (`choice1-…` or `choice2-…`). */
  choice: 1 | 2;
}

/**
 * The ordered radio rows shared by the application wizard and the edit form. The ids are the
 * contract the e2e suite asserts (`choice1-RK`, `choice2-ER`); the label shows the code plus the
 * application-facing description.
 */
export function AgeGroupRadioOptions({ options, choice }: AgeGroupRadioOptionsProps) {
  return (
    <>
      {options.map((option) => (
        <div key={option.code} className="flex items-center space-x-2">
          <RadioGroupItem value={option.code} id={`choice${choice}-${option.code}`} />
          <Label htmlFor={`choice${choice}-${option.code}`} className="font-normal cursor-pointer">
            {option.code} - {option.applicationDescription}
          </Label>
        </div>
      ))}
    </>
  );
}
