import { api } from '@workspace/backend/convex/_generated/api';
import { ConvexHttpClient } from 'convex/browser';
import type { SessionId } from 'convex-helpers/server/sessions';

import { getConvexUrl } from './env';

export function referenceClient(): ConvexHttpClient {
  return new ConvexHttpClient(getConvexUrl());
}

const WRITE_GATE_INSTRUCTIONS =
  'The reference write gate is closed on this Convex deployment.\n' +
  'Run: cd services/backend && npx convex env set JCEP_REFERENCE_WRITES_ENABLED true\n' +
  'Ensure the deployment matches NEXT_PUBLIC_CONVEX_URL in apps/webapp/.env.local';

/** The published generation the application currently serves. */
export async function latestProgrammeGeneration(client: ConvexHttpClient): Promise<number> {
  const latest = await client.query(api.programmeApplicationContent.getPublished, {});
  if (latest.ready !== true) {
    throw new Error(
      'Programme content is not published on this deployment. Run `pnpm migrate` first.'
    );
  }
  return latest.value.generation;
}

/**
 * Publishes a byte-identical copy as the next generation, so the audit text never diverges while
 * the generation number advances. Returns the new published generation.
 */
export async function publishIdenticalProgrammeRevision(
  client: ConvexHttpClient,
  sessionId: SessionId
): Promise<number> {
  const latest = await client.query(api.programmeApplicationContent.getPublished, {});
  if (latest.ready !== true) {
    throw new Error('Programme content is not published on this deployment.');
  }
  const { generation, ...content } = latest.value;
  const next = generation + 1;
  try {
    await client.mutation(api.programmeApplicationContent.create, {
      sessionId,
      id: String(next),
      content,
    });
    await client.mutation(api.programmeApplicationContent.publish, {
      sessionId,
      id: String(next),
      expectedRevision: 1,
    });
  } catch (error) {
    const code = (error as { data?: { code?: string } }).data?.code;
    if (code === 'WRITE_DISABLED') throw new Error(WRITE_GATE_INSTRUCTIONS);
    throw error;
  }
  return next;
}
