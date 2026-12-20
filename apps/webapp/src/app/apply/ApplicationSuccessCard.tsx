'use client';

import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** Confirmation for a submitted application. The member ID appears when the server returns one. */
export function ApplicationSuccessCard({ memberId }: { memberId: string | null }) {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-2xl mx-auto">
        <Card className="p-8">
          <div className="text-center space-y-6">
            <CheckCircle2 className="w-16 h-16 text-green-600 dark:text-green-400 mx-auto" />
            <h1 className="text-3xl font-bold text-foreground">Application Submitted!</h1>
            <p className="text-muted-foreground">
              Thank you for applying to the Junior Commander Exposure Programme. We have received
              your application and will be in touch soon.
            </p>
            {memberId && (
              <p className="text-sm text-muted-foreground">
                Your member ID is{' '}
                <span className="font-mono text-xs font-bold tracking-wide tabular-nums text-foreground">
                  {memberId}
                </span>
              </p>
            )}
            <div className="pt-4">
              <Link href="/">
                <Button>Return to Home</Button>
              </Link>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
