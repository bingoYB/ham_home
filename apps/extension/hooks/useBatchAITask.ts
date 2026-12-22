import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { aiTaskStorage } from '@/lib/storage/ai-task-storage';
import { organizeBookmarks, type OrganizeFailure } from '@/lib/services/batch-organize-service';
import { getAgentErrorMessage } from '@/lib/agent/errors';
import type { BatchAITask, BatchAITaskProgress } from '@/lib/storage/ai-task-storage';
import type { BookmarkOrganizeMode } from '@/types';
import { useBookmarks } from '@/contexts/BookmarkContext';
import { useExclusiveTask } from './useExclusiveTask';

export interface BatchAITaskResult {
  success: number;
  failed: number;
  error?: string;
}

const toResult = ({ success, failed, error }: BatchAITaskProgress): BatchAITaskResult => ({ success, failed, error });

/**
 * Batch organize as the bookmark list shows and starts it. The stored progress
 * is the only state there is, so every page shows the task, whichever one runs it.
 */
export function useBatchAITask() {
  const { t } = useTranslation();
  const [progress, setProgress] = useState<BatchAITaskProgress | null>(null);
  const [lastResult, setLastResult] = useState<BatchAITaskResult | null>(null);
  const { refreshBookmarks, refreshCategories, pauseWatchers, resumeWatchers } = useBookmarks();
  const isProcessing = progress?.status === 'running';

  useEffect(() => {
    void aiTaskStorage.getTask().then((task) => setProgress(task?.progress ?? null));
    return aiTaskStorage.watchProgress((next, previous) => {
      setProgress(next);
      if (next?.status === 'failed') setLastResult(toResult(next));
      else if (next && next.taskId !== previous?.taskId) setLastResult(null);
      // A task that is gone was finished, or stopped halfway.
      else if (!next && previous?.status === 'running' && previous.processed >= previous.total) {
        setLastResult(toResult(previous));
      }
    });
  }, []);

  const runTask = useCallback(async ({ payload, progress: start }: BatchAITask) => {
    const controller = new AbortController();
    // Clearing the task stops it, from whichever page.
    const unwatch = aiTaskStorage.watchProgress((next) => {
      if (next?.taskId !== payload.id) controller.abort();
    });
    pauseWatchers();

    let { currentIndex, processed, success, failed, error: firstError } = start;
    const describeFailure = ({ problem }: OrganizeFailure) => problem
      ? `${problem.bookmark.title || problem.bookmark.url}: ${getAgentErrorMessage(problem.error, t('ai:status.failed'))}`
      : t('ai:error.bookmarkNotFound');
    try {
      const steps = organizeBookmarks({
        bookmarkIds: payload.bookmarkIds.slice(currentIndex),
        mode: payload.mode,
        signal: controller.signal,
      });
      for await (const step of steps) {
        currentIndex += step.processed;
        processed += step.processed;
        failed += step.failures.length;
        success += step.processed - step.failures.length;
        if (step.failures.length > 0) firstError ||= describeFailure(step.failures[0]);

        const counts = { currentIndex, processed, success, failed, error: firstError };
        await aiTaskStorage.updateProgress((stored) => stored.taskId === payload.id ? { ...stored, ...counts } : stored);
      }
      await aiTaskStorage.clearTask();
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error('[BatchAITask] error:', error);
      await aiTaskStorage.markTaskFailed(getAgentErrorMessage(error, t('ai:status.failed')));
    } finally {
      unwatch();
      resumeWatchers();
      await refreshBookmarks();
      await refreshCategories();
    }
  }, [pauseWatchers, resumeWatchers, refreshBookmarks, refreshCategories, t]);

  const { runAlone } = useExclusiveTask('batch-ai-task', async () => {
    const task = await aiTaskStorage.getTask();
    if (task?.progress.status === 'running') {
      await runTask(task);
    } else if (task) {
      setLastResult(toResult(task.progress));
      await aiTaskStorage.clearTask();
    }
  });

  const startTask = async (bookmarkIds: string[], mode: BookmarkOrganizeMode = 'all') => {
    if (isProcessing) return;
    await runAlone(async () => runTask(await aiTaskStorage.createTask(bookmarkIds, mode)));
  };

  const cancelTask = () => aiTaskStorage.clearTask();

  return {
    isProcessing,
    progress,
    lastResult,
    startTask,
    cancelTask
  };
}
