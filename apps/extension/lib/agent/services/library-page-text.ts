import pLimit from "p-limit";
import { containsPrivateContent } from "@/lib/privacy/privacy-detector";
import { bookmarkStorage } from "@/lib/storage/bookmark-storage";
import type { BookmarkOrganizeMode } from "@/types";
import { fetchPageContentForAI } from "../fetch-page-content";
import { excerptMarkdown } from "../page-text";

/** Pages read from the web at once. They are on different servers, and some never answer. */
const PAGE_CONCURRENCY = 10;
/** A description of this length says enough to choose a category or tags. */
const ENOUGH_DESCRIPTION = 30;

export interface PageTextOptions {
  mode: BookmarkOrganizeMode;
  /** Whether to read pages from the web. */
  fetchPages: boolean;
  /** Bookmarks that may have a saved copy of their page, by id. Read once, because the copies are stored together. */
  savedIds?: readonly string[];
  /** The most characters per page. */
  maxLength: number;
  signal: AbortSignal;
}

export interface PageTextSource {
  id: string;
  url: string;
  description?: string;
}

async function readSavedTexts(ids: readonly string[], maxLength: number): Promise<ReadonlyMap<string, string>> {
  if (ids.length === 0) return new Map();
  const contents = await bookmarkStorage.getContentsMap();
  return new Map(ids.filter((id) => contents[id]).map((id) => [id, excerptMarkdown(contents[id], maxLength)]));
}

/**
 * Returns a function that finds out what a bookmark's page is about, from the
 * copy saved with the bookmark or else from the web. Resolves to an empty text
 * when neither works: AI then has to make do with the title. Pages the privacy
 * rules name are never read, so that no text of them reaches a model.
 *
 * Example:
 * ```ts
 * const readPageText = await createPageTextReader({ mode: "all", fetchPages: true, maxLength: 1200, signal });
 * const text = await readPageText({ id: "1", url: "https://react.dev/learn" });
 * ```
 */
export async function createPageTextReader(options: PageTextOptions): Promise<(source: PageTextSource) => Promise<string>> {
  const { mode, fetchPages, savedIds = [], maxLength, signal } = options;
  const savedTexts = await readSavedTexts(savedIds, maxLength);
  const limit = pLimit(PAGE_CONCURRENCY);

  return async ({ id, url, description = "" }) => {
    if (mode !== "all" && description.trim().length >= ENOUGH_DESCRIPTION) return "";
    const saved = savedTexts.get(id);
    if (!saved && !fetchPages) return "";
    if ((await containsPrivateContent(url)).isPrivate) return "";
    if (saved) return saved;
    try {
      return await limit(() => fetchPageContentForAI(url, { signal, maxLength }));
    } catch (error) {
      signal.throwIfAborted();
      console.warn(`[LibraryAnalysis] Could not read ${url}, using its title only:`, error);
      return "";
    }
  };
}
