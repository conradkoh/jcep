'use client';

import { ChevronDown, ChevronUp, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

import { useCreateReviewForm } from '../../hooks/useReviewForm';
import type { AgeGroup } from '../../types';
import {
  formatRotationLabel,
  getDefaultRotationNumber,
  getRotationNumberOptions,
} from '../../utils/rotationUtils';

import { Button, buttonVariants } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
// fallow-ignore-next-line code-duplication
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { CommanderPicker } from '@/modules/directory/components/CommanderPicker';
import { ContactPicker } from '@/modules/directory/components/ContactPicker';
import type { ContactPickerRow } from '@/modules/directory/types';
import { AgeGroupSelect } from '@/modules/jcep/components/AgeGroupSelect';

interface ReviewFormCreateProps {
  /** Path to navigate to after successful creation. Defaults to `/app/review`. */
  redirectTo?: string;
}

/**
 * Admin review-form creation. The host page guards `reviews:manage`. Both people come from the
 * contact directory, so the form records the directory links and snapshots the directory names.
 */
export function ReviewFormCreate({ redirectTo = '/app/review' }: ReviewFormCreateProps) {
  const router = useRouter();
  const createForm = useCreateReviewForm();

  const currentYear = new Date().getFullYear();
  const [buddy, setBuddy] = useState<ContactPickerRow | null>(null);
  const [juniorCommander, setJuniorCommander] = useState<ContactPickerRow | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Advanced options with sensible defaults
  const [rotationYear, setRotationYear] = useState(currentYear);
  const [rotationNumber, setRotationNumber] = useState(getDefaultRotationNumber());
  const [ageGroup, setAgeGroup] = useState<AgeGroup | ''>('RK');
  const [evaluationDate, setEvaluationDate] = useState<Date>(new Date());

  const canCreate = buddy !== null && juniorCommander !== null;

  const handleCreate = async () => {
    if (buddy === null || juniorCommander === null) {
      return;
    }
    if (!ageGroup) {
      toast.error('Please select an age group');
      return;
    }

    setIsCreating(true);
    try {
      await createForm({
        rotationYear,
        rotationNumber,
        buddyUserId: null,
        buddyContactId: buddy.contactId,
        juniorCommanderUserId: null,
        juniorCommanderContactId: juniorCommander.contactId,
        ageGroup,
        evaluationDate: evaluationDate.getTime(),
      });

      toast.success('Review form created!');
      router.push(redirectTo);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to create form');
      setIsCreating(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <Users className="h-6 w-6 text-primary" />
        </div>
        <h1 className="text-2xl font-bold text-foreground">Create Review Form</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose the buddy and the junior commander from the contact directory
        </p>
      </div>

      <div className="space-y-4 rounded-lg border border-border bg-card p-6">
        <div className="space-y-2">
          <Label className="text-sm font-medium text-foreground">Buddy</Label>
          <CommanderPicker value={buddy} onChange={setBuddy} />
        </div>

        <div className="space-y-2">
          <Label className="text-sm font-medium text-foreground">Junior Commander</Label>
          <ContactPicker mode="directory" value={juniorCommander} onChange={setJuniorCommander} />
        </div>

        <Collapsible open={showAdvanced} onOpenChange={setShowAdvanced}>
          <CollapsibleTrigger
            className={cn(
              buttonVariants({ variant: 'ghost', size: 'sm' }),
              'w-full justify-between text-muted-foreground'
            )}
          >
            <span>Advanced Options</span>
            {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-4 pt-4">
            <div className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">
              <p>
                Default: <strong>{formatRotationLabel(rotationYear, rotationNumber)}</strong>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="rotationYear" className="text-sm font-medium text-foreground">
                  Year
                </Label>
                <Input
                  id="rotationYear"
                  type="number"
                  value={rotationYear}
                  onChange={(e) => setRotationYear(Number.parseInt(e.target.value))}
                  min={2020}
                  max={2100}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="rotationNumber" className="text-sm font-medium text-foreground">
                  Rotation
                </Label>
                <Select
                  value={String(rotationNumber)}
                  onValueChange={(value) =>
                    value !== null && setRotationNumber(Number.parseInt(value))
                  }
                >
                  <SelectTrigger id="rotationNumber" className="mt-1">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {getRotationNumberOptions().map((option) => (
                      <SelectItem key={option.value} value={String(option.value)}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label htmlFor="ageGroup" className="text-sm font-medium text-foreground">
                Age Group
              </Label>
              <AgeGroupSelect
                value={ageGroup}
                onValueChange={setAgeGroup}
                placeholder="Select age group"
                className="mt-1"
              />
            </div>

            <div>
              <Label className="text-sm font-medium text-foreground">Evaluation Date</Label>
              <Popover>
                <PopoverTrigger
                  className={cn(
                    buttonVariants({ variant: 'outline' }),
                    'mt-1 w-full justify-start text-left font-normal'
                  )}
                >
                  {evaluationDate.toLocaleDateString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={evaluationDate}
                    onSelect={(date) => date && setEvaluationDate(date)}
                  />
                </PopoverContent>
              </Popover>
            </div>
          </CollapsibleContent>
        </Collapsible>

        <div className="flex gap-2 pt-4">
          <Button onClick={handleCreate} disabled={isCreating || !canCreate} className="flex-1">
            {isCreating ? 'Creating...' : 'Create Form'}
          </Button>
          <Button variant="outline" onClick={() => router.back()} disabled={isCreating}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}
