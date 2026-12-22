import { useCallback, useEffect, useRef, useState } from 'react';
import { importTaskStorage, type HtmlImportTask } from '@/lib/storage/import-task-storage';

/**
 * Follows the HTML or browser import that is stored, whether it runs in this
 * page, in another tab, or here since before the user left the page.
 *
 * Example:
 * ```ts
 * const { task, isRunning, getLastTask } = useStoredImport();
 * ```
 */
export function useStoredImport() {
  const [task, setTask] = useState<HtmlImportTask | null>(null);
  const lastTask = useRef<HtmlImportTask | null>(null);

  useEffect(() => {
    const show = (next: HtmlImportTask | null) => {
      if (next) lastTask.current = next;
      setTask(next);
    };
    const read = async () => show(await importTaskStorage.getHtmlTask());

    void read();
    return importTaskStorage.watchHtmlProgress((progress) => {
      const payload = lastTask.current?.payload;
      // The list of bookmarks can be long and does not change, so it is read once per import.
      if (progress && payload?.id === progress.taskId) show({ payload, progress });
      else void read();
    });
  }, []);

  /** The import as it was last seen, also after it is done and gone. */
  const getLastTask = useCallback(() => lastTask.current, []);

  return {
    task,
    // A cancelled import runs until the page that works on it has stopped.
    isRunning: task?.progress.status === 'running' || task?.progress.status === 'cancelled',
    getLastTask,
  };
}
