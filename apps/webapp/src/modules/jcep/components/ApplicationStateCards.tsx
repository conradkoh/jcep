'use client';

import { Shield } from 'lucide-react';
import Link from 'next/link';

import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface ApplicationAccessDeniedProps {
  /** Selects the single verb that differs between the view and edit pages. */
  action: 'view' | 'edit';
}

/** The shared authorisation gate for the application detail and edit routes. */
export function ApplicationAccessDenied({ action }: ApplicationAccessDeniedProps) {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-4xl mx-auto">
        <Card className="p-8">
          <div className="flex flex-col items-center justify-center space-y-4 text-center">
            <Shield className="h-12 w-12 text-muted-foreground" />
            <h1 className="text-2xl font-bold text-foreground">Access Denied</h1>
            <p className="text-muted-foreground">
              Only system administrators can {action} JCEP applications.
            </p>
            <Link href="/app" className={buttonVariants({ variant: 'outline' })}>
              Back to Dashboard
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

/** The shared loading card for the application detail and edit routes. */
export function ApplicationLoadingCard() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-4xl mx-auto">
        <Card className="p-8">
          <div className="text-center">
            <p className="text-muted-foreground">Loading application...</p>
          </div>
        </Card>
      </div>
    </div>
  );
}

/** The shared not-found card for the application detail and edit routes. */
export function ApplicationNotFoundCard() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-4xl mx-auto">
        <Card className="p-8">
          <div className="text-center space-y-4">
            <p className="text-muted-foreground">Application not found.</p>
            <Link href="/app/applications" className={buttonVariants({ variant: 'outline' })}>
              Back to Applications
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
