/**
 * Queue embedding generation for bookmarks (background only).
 * No-op when semantic search is off or not configured.
 */
import { bookmarkStorage, configStorage } from "@/lib/storage";
import { embeddingClient } from "./embedding-client";
import { embeddingQueue } from "./embedding-queue";

export async function queueBookmarkEmbeddings(
  bookmarkIds: readonly string[],
  options: { waitForCompletion?: boolean } = {},
): Promise<void> {
  if (bookmarkIds.length === 0) return;

  const config = await configStorage.getEmbeddingConfig();
  if (!config.enabled) return;

  await embeddingClient.loadConfig();
  if (!embeddingClient.isEnabled()) return;

  // Read once: looking bookmarks up one by one would read the whole library for each of them.
  const wanted = new Set(bookmarkIds);
  const bookmarks = await bookmarkStorage.getBookmarks();
  await embeddingQueue.addBookmarks(bookmarks.filter(({ id }) => wanted.has(id)));

  if (embeddingQueue.getStatus().isProcessing) return;
  const started = embeddingQueue.start();
  if (options.waitForCompletion) await started;
  else void started.catch(() => undefined);
}
