/** Gets imported bookmarks ready to be written: checks them and has AI fill them in. */
import { libraryAnalysisService, type LibraryAnalysisOutcome } from "@/lib/agent/services/library-analysis-service";
import { bookmarkStorage } from "@/lib/storage/bookmark-storage";
import type { BookmarkToImport, ImportTaskOptions } from "@/lib/storage/import-task-storage";
import type { LocalCategory } from "@/types";
import type { ImportFailure } from "@/types/bookmark-import";
import {
  canAnalyzeImportedBookmark,
  getBookmarkImportFailure,
  getImportedBookmarkTitle,
} from "@/utils/bookmark-import.utils";

/** Bookmarks written at once when there is nothing to wait for. */
const WRITE_BATCH_SIZE = 200;

export interface PreparedBookmark {
  bookmark: BookmarkToImport;
  status: "ready" | "duplicate" | "invalid";
  description: string;
  categoryId: string | null;
  tags: string[];
  /** Categories created for this bookmark. */
  newCategories: LocalCategory[];
  /** Whether AI filled it in. */
  analyzed: boolean;
  /** Why it cannot be imported, when it is invalid. */
  failure?: ImportFailure;
  /** Why AI could not fill it in. It is imported without. */
  aiError?: Error;
}

export interface PrepareImportOptions {
  /** The bookmarks that are left to import. */
  rows: readonly BookmarkToImport[];
  options: ImportTaskOptions;
  /** Normalized addresses that are in the library already. */
  existingUrls: ReadonlySet<string>;
  signal?: AbortSignal;
}

/** Sorts out rows that cannot be imported or are in the library already, also within the file. */
function checkRows(rows: readonly BookmarkToImport[], existingUrls: ReadonlySet<string>): PreparedBookmark[] {
  const seen = new Set(existingUrls);
  return rows.map((row) => {
    const bookmark = { ...row, title: getImportedBookmarkTitle(row.url, row.title) };
    const failure = getBookmarkImportFailure(bookmark);
    const empty = { bookmark, description: "", categoryId: null, tags: [], newCategories: [], analyzed: false };
    if (failure) return { ...empty, status: "invalid", failure };
    const url = bookmarkStorage.normalizeUrlPublic(bookmark.url);
    if (seen.has(url)) return { ...empty, status: "duplicate" };
    seen.add(url);
    return { ...empty, status: "ready", categoryId: bookmark.parentCategoryId };
  });
}

function applyOutcome(prepared: PreparedBookmark, { result, error }: LibraryAnalysisOutcome): PreparedBookmark {
  return result ? { ...prepared, ...result, analyzed: true } : { ...prepared, aiError: error };
}

/**
 * Prepares bookmarks for import and yields them in their order, as many at a
 * time as are ready to be written. With AI analysis that is a few at a time,
 * so an import that is interrupted loses little.
 *
 * Example:
 * ```ts
 * for await (const prepared of prepareImport({ rows, options, existingUrls, signal })) await write(prepared);
 * ```
 */
export async function* prepareImport(input: PrepareImportOptions): AsyncGenerator<PreparedBookmark[]> {
  const { rows, options, existingUrls, signal } = input;
  const prepared = checkRows(rows, existingUrls);
  let next = 0;

  // Folders and AI categories exclude each other: whoever keeps the folders gets no analysis.
  if (options.enableAIAnalysis && !options.preserveFolders) {
    const items = prepared.flatMap(({ status, bookmark }, index) =>
      status === "ready" && canAnalyzeImportedBookmark(bookmark.url)
        ? [{ id: String(index), url: bookmark.url, title: bookmark.title }]
        : [],
    );
    for await (const outcomes of libraryAnalysisService.analyze({ items, fetchPages: options.fetchPageContent, signal })) {
      for (const outcome of outcomes) prepared[Number(outcome.id)] = applyOutcome(prepared[Number(outcome.id)], outcome);
      const end = Number(outcomes.at(-1)!.id) + 1;
      yield prepared.slice(next, end);
      next = end;
    }
  }

  while (next < prepared.length) {
    signal?.throwIfAborted();
    yield prepared.slice(next, next + WRITE_BATCH_SIZE);
    next += WRITE_BATCH_SIZE;
  }
}
