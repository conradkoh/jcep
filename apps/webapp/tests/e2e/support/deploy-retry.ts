/**
 * Retry policy for the cold-start deploy race.
 *
 * The Playwright webServer probe only waits for Next.js, so the first `convex dev` deploy
 * (which pushes the e2e functions asynchronously) can still be in flight when the global
 * lifecycle or an admin fixture calls one. Treat a missing function as transient and retry
 * briefly; any other error propagates at once.
 */

/** How long a caller keeps retrying a missing function. */
const DEPLOY_RACE_TIMEOUT_MS = 60_000;
/** Pause between two attempts. */
const RETRY_INTERVAL_MS = 2_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** True when the deployment has not pushed the called function yet. */
export function isDeployRace(error: unknown): boolean {
  return errorMessage(error).includes('Could not find public function');
}

/** Run `fn`, retrying only a missing-function deploy race until the deadline. */
export async function runWithDeployRetry<T>(fn: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + DEPLOY_RACE_TIMEOUT_MS;
  for (;;) {
    try {
      return await fn();
    } catch (error) {
      if (isDeployRace(error) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_INTERVAL_MS));
        continue;
      }
      throw error;
    }
  }
}
