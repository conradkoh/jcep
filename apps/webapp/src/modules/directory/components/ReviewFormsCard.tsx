'use client';

import Link from 'next/link';

import type { ContactRecord } from '../types';
import { formatReviewStatus } from '../utils/format';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface ReviewFormsCardProps {
  forms: ContactRecord['reviewForms'];
}

const SECTION_LABEL = 'text-[10px] font-bold uppercase tracking-wider text-muted-foreground';

function RoleSection({ title, rows }: { title: string; rows: ContactRecord['reviewForms'] }) {
  return (
    <section className="space-y-2">
      <div className="sticky top-0 z-10 flex items-center justify-between bg-card py-2">
        <h3 className={SECTION_LABEL}>{title}</h3>
        <Badge variant="secondary">{rows.length}</Badge>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">{`No forms as ${title.toLowerCase()}.`}</p>
      ) : (
        <ul className="max-h-[360px] space-y-2 overflow-y-auto">
          {rows.map((row) => (
            <li key={`${row.formId}-${row.role}`} className="rounded-lg border border-border p-3">
              <Link
                href={`/app/review/${row.formId}`}
                className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
              >
                {`${row.rotationYear} · Rotation ${row.rotationNumber}`}
              </Link>
              <p className="text-xs text-muted-foreground">
                {row.role === 'jc'
                  ? `Buddy · ${row.buddyName}`
                  : `Junior Commander · ${row.juniorCommanderName}`}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <Badge variant="outline">{formatReviewStatus(row.status)}</Badge>
                {row.archived && <Badge variant="outline">Archived</Badge>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Every form where the contact is Junior Commander or buddy. Review labels only, never a stage. */
export function ReviewFormsCard({ forms }: ReviewFormsCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold uppercase tracking-wider">
          Review forms
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <RoleSection title="AS JUNIOR COMMANDER" rows={forms.filter((row) => row.role === 'jc')} />
        <RoleSection title="AS BUDDY" rows={forms.filter((row) => row.role === 'buddy')} />
      </CardContent>
    </Card>
  );
}
