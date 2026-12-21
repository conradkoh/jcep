import { IdCard, ShieldX, Users } from 'lucide-react';
import Link from 'next/link';

import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';

/** Permission-denied fallback for every directory route. */
export function DirectoryAccessDenied() {
  return (
    <Card className="mx-auto mt-12 max-w-md p-8 text-center">
      <ShieldX className="mx-auto mb-3 size-10 text-destructive/60" />
      <h2 className="text-lg font-semibold text-foreground">Directory unavailable</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        You do not have access to the contact directory.
      </p>
      <Link href="/app" className={buttonVariants({ variant: 'outline', className: 'mt-4' })}>
        Back to Dashboard
      </Link>
    </Card>
  );
}

/** A member ID that does not exist, or a contact the caller cannot see. */
export function DirectoryNotFoundCard({ memberId }: { memberId: string }) {
  return (
    <EmptyState
      icon={IdCard}
      title="Contact not found"
      description={`${memberId} does not exist or the contact is not visible.`}
      action={
        <Link href="/app/contacts" className={buttonVariants({ variant: 'outline' })}>
          Back to Contacts
        </Link>
      }
    />
  );
}

/** Six table rows at md+ and six compact cards below md. */
export function DirectoryListSkeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      <div className="hidden space-y-2 md:block">
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <Skeleton key={row} className="h-14 w-full" />
        ))}
      </div>
      <div className="space-y-3 md:hidden">
        {[0, 1, 2, 3, 4, 5].map((card) => (
          <Skeleton key={card} className="h-[62px] w-full" />
        ))}
      </div>
    </div>
  );
}

/** The empty directory: no contacts at all. */
export function DirectoryEmptyCreateCard({ onCreate }: { onCreate: () => void }) {
  return (
    <EmptyState
      icon={Users}
      title="No contacts yet"
      description="Create the first contact to start the directory."
      action={<Button onClick={onCreate}>Create Contact</Button>}
    />
  );
}
