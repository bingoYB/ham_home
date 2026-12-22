/** Batch organize: has AI fill in bookmarks of the library again and saves what it finds out. */
import {
  libraryAnalysisService,
  type LibraryAnalysisItem,
  type LibraryAnalysisResult,
} from "@/lib/agent/services/library-analysis-service";
import { bookmarkStorage } from "@/lib/storage/bookmark-storage";
import type { BookmarkOrganizeMode, LocalBookmark } from "@/types";

export interface OrganizeBookmarksOptions {
  bookmarkIds: readonly string[];
  /** What to change. Default: everything. */
  mode?: BookmarkOrganizeMode;
  signal?: AbortSignal;
}

export interface OrganizeFailure {
  id: string;
  /** What AI failed on. Missing when the bookmark does not exist any more. */
  problem?: { bookmark: LocalBookmark; error: Error };
}

/** Bookmarks that are done with, in the order they were asked for. */
export interface OrganizeStep {
  processed: number;
  /** Those of them that did not change. */
  failures: OrganizeFailure[];
}

/** Only what AI answered: a field it left out keeps its value. */
function toUpdate({ description, categoryId, tags }: LibraryAnalysisResult): Partial<LocalBookmark> {
  return {
    ...(description ? { description } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(tags.length > 0 ? { tags } : {}),
  };
}

/**
 * Organizes bookmarks and reports after each batch that was saved, so that the
 * caller can keep count and go on from there later.
 *
 * Example:
 * ```ts
 * for await (const { processed } of organizeBookmarks({ bookmarkIds, signal })) done += processed;
 * ```
 */
export async function* organizeBookmarks(options: OrganizeBookmarksOptions): AsyncGenerator<OrganizeStep> {
  const { bookmarkIds, mode, signal } = options;
  const byId = new Map((await bookmarkStorage.getBookmarks()).map((bookmark) => [bookmark.id, bookmark]));
  const items: LibraryAnalysisItem[] = bookmarkIds.flatMap((id) => byId.get(id) ?? []);
  let reported = 0;

  /** Reports the bookmarks up to `end`. Those that do not exist go along with the ones around them. */
  const report = (end: number, failures: OrganizeFailure[]): OrganizeStep => {
    const missing = bookmarkIds.slice(reported, end).filter((id) => !byId.has(id));
    const step = { processed: end - reported, failures: [...failures, ...missing.map((id) => ({ id }))] };
    reported = end;
    return step;
  };

  for await (const outcomes of libraryAnalysisService.analyze({ items, mode, fetchPages: true, inLibrary: true, signal })) {
    const updated = new Set(
      await bookmarkStorage.updateBookmarks(
        outcomes.flatMap(({ id, result }) => (result ? [{ id, data: toUpdate(result) }] : [])),
      ),
    );
    const failures = outcomes.flatMap(({ id, error }): OrganizeFailure[] => {
      if (error) return [{ id, problem: { bookmark: byId.get(id)!, error } }];
      // It was deleted while AI was working on it.
      return updated.has(id) ? [] : [{ id }];
    });
    yield report(bookmarkIds.indexOf(outcomes.at(-1)!.id, reported) + 1, failures);
  }
  if (reported < bookmarkIds.length) yield report(bookmarkIds.length, []);
}
