'use client';

import type { ProgrammeApplicationCopy as ProgrammeApplicationCopyContent } from '@workspace/backend/application/referenceOperatorContracts';

/** Fixed copy: an unavailable revision never surfaces a backend message. */
export const PROGRAMME_CONTENT_UNAVAILABLE =
  'The programme content is unavailable. Refresh the page to try again.';

interface ProgrammeApplicationCopyProps {
  content: ProgrammeApplicationCopyContent;
  /** Renders the acknowledgement paragraph in the dialog's inset box. */
  showAcknowledgement?: boolean;
}

export function ProgrammeApplicationCopy({
  content,
  showAcknowledgement = false,
}: ProgrammeApplicationCopyProps) {
  return (
    <>
      <div className="p-4 bg-accent/40 rounded-md">
        <h3 className="font-semibold text-foreground mb-2">{content.motto.title}</h3>
        <p className="text-sm text-muted-foreground">
          <span className="font-medium">&quot;{content.motto.emphasis}&quot;</span>{' '}
          {`- ${content.motto.body}`}
        </p>
      </div>

      <div className="p-4 bg-accent/40 rounded-md">
        <h3 className="font-semibold text-foreground mb-2">{content.pledge.title}</h3>
        <p className="text-sm text-muted-foreground">{content.pledge.body}</p>
      </div>

      <div className="p-4 bg-accent/40 rounded-md">
        <h3 className="font-semibold text-foreground mb-2">{content.code.title}</h3>
        <div className="text-sm text-muted-foreground space-y-1">
          {content.code.entries.map((entry) => (
            <p key={entry.label}>
              <span className="font-bold">{entry.label}:</span> {entry.body}
            </p>
          ))}
        </div>
      </div>

      {showAcknowledgement && (
        <div className="p-4 border rounded-md bg-muted/30">
          <p className="text-sm text-muted-foreground">{content.acknowledgement}</p>
        </div>
      )}
    </>
  );
}
