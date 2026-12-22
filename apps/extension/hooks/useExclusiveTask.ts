import { useCallback, useEffect, useRef } from 'react';

/**
 * Lets only one page at a time work on a stored task. A page the user leaves
 * goes on with its task, so coming back to it or opening another tab must not
 * start the same work again. Such a page waits for its turn instead: `onTurn`
 * runs once no other page works on the task, because it is done or because the
 * tab it ran in was closed.
 *
 * Example:
 * ```ts
 * const { runAlone } = useExclusiveTask('html-import', resumeStoredImport);
 * await runAlone(() => runImport(newImport));
 * ```
 */
export function useExclusiveTask(name: string, onTurn: () => Promise<void>) {
  const onTurnRef = useRef(onTurn);
  useEffect(() => {
    onTurnRef.current = onTurn;
  });

  useEffect(() => {
    const leaving = new AbortController();
    navigator.locks
      .request(name, { signal: leaving.signal }, () => onTurnRef.current())
      .catch((error: unknown) => {
        if (!leaving.signal.aborted) console.error(`[${name}] Failed to resume the task:`, error);
      });
    // This only ends the waiting. A task that runs already goes on.
    return () => leaving.abort();
  }, [name]);

  const runAlone = useCallback(
    async (job: () => Promise<void>): Promise<void> => {
      await navigator.locks.request(name, job);
    },
    [name],
  );

  return { runAlone };
}
