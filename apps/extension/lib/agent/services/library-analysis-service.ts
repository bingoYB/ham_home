import { bookmarkStorage } from "@/lib/storage/bookmark-storage";
import type { BookmarkOrganizeMode, LocalCategory } from "@/types";
import { readAIPreferences } from "../ai-preferences";
import { planBatches } from "../batch-plan";
import { createAIRecommendedCategory, matchCategoryByName } from "../category-utils";
import { classifyRequestFailure, getAgentErrorMessage } from "../errors";
import { LibraryContext } from "../library-context";
import { createRequestGate } from "../request-gate";
import { createPageTextReader } from "./library-page-text";
import { createLibraryQuestions, type BookmarkAnswer } from "./library-questions";

/** Bookmarks worked on ahead of the next result, so that a page that loads slowly holds nothing else up. */
const LOOK_AHEAD = 40;
/**
 * With fewer categories than this, the first answers bring in most of them.
 * The first requests then go out one after the other, because later ones can
 * only reuse a category they know of.
 */
const FEW_CATEGORIES = 10;

export interface LibraryAnalysisItem {
  /** Names the bookmark in the outcomes. */
  id: string;
  url: string;
  title: string;
  description?: string;
}

export interface LibraryAnalysisOptions {
  items: readonly LibraryAnalysisItem[];
  /** What to fill in. Default: everything. */
  mode?: BookmarkOrganizeMode;
  /** Whether to read the pages from the web. Without their text AI only knows the titles. */
  fetchPages?: boolean;
  /** Whether the items are bookmarks of the library, which may have a saved copy of their page. */
  inLibrary?: boolean;
  signal?: AbortSignal;
}

export interface LibraryAnalysisResult {
  description: string;
  categoryId: string | null;
  tags: string[];
  /** Categories created for this bookmark. */
  newCategories: LocalCategory[];
}

/** What AI found out about a bookmark, or why it failed. A result can lack single fields. */
export type LibraryAnalysisOutcome =
  | { id: string; result: LibraryAnalysisResult; error?: undefined }
  | { id: string; result?: undefined; error: Error };

class LibraryAnalysisService {
  /**
   * Analyzes many bookmarks with AI, for import and batch organize. Yields the
   * outcomes in the order of `items`, a few at a time, as soon as they are
   * there. Categories AI comes up with are created when their bookmark is
   * yielded, so stopping early leaves none behind. A bookmark that fails has an
   * error in its outcome; only cancelling through `signal` throws.
   *
   * Example:
   * ```ts
   * for await (const outcomes of libraryAnalysisService.analyze({ items, fetchPages: true, signal })) {
   *   await save(outcomes);
   * }
   * ```
   */
  async *analyze(options: LibraryAnalysisOptions): AsyncGenerator<LibraryAnalysisOutcome[]> {
    const { items, mode = "all", fetchPages = false, inLibrary = false } = options;
    options.signal?.throwIfAborted();
    if (items.length === 0) return;
    const stop = new AbortController();
    const signal = options.signal ? AbortSignal.any([options.signal, stop.signal]) : stop.signal;

    try {
      const [preferences, categories, bookmarks] = await Promise.all([
        readAIPreferences("batch"),
        bookmarkStorage.getCategories(),
        bookmarkStorage.getBookmarks(),
      ]);
      const plan = planBatches({ ...preferences, mode, count: items.length });
      const library = new LibraryContext(categories, bookmarks, preferences.presetTags);
      const readPageText = await createPageTextReader({
        mode, fetchPages, maxLength: plan.excerptLength, signal,
        savedIds: inLibrary ? items.map(({ id }) => id) : [],
      });
      const gate = createRequestGate({
        concurrency: plan.concurrency,
        start: mode !== "tags" && categories.length < FEW_CATEGORIES ? 1 : plan.start,
        classify: classifyRequestFailure,
        signal,
      });
      const questions = createLibraryQuestions({ mode, preferences, plan, library, gate, signal });

      const analyze = async (batch: readonly LibraryAnalysisItem[]) => {
        const texts = await Promise.all(batch.map(readPageText));
        return questions.ask(batch.map((item, index) => ({ ...item, text: texts[index] })));
      };

      const running: Array<{ batch: readonly LibraryAnalysisItem[]; answers: Promise<BookmarkAnswer[]> }> = [];
      let started = 0;
      let finished = 0;
      const startMore = () => {
        while (started < items.length && started - finished < LOOK_AHEAD) {
          const batch = items.slice(started, started + questions.batchSize);
          const answers = analyze(batch);
          // A batch can be cancelled before anybody waits for it.
          answers.catch(() => undefined);
          running.push({ batch, answers });
          started += batch.length;
        }
      };

      startMore();
      for (let next = running.shift(); next; next = running.shift()) {
        const { batch } = next;
        const answers = await next.answers;
        finished += batch.length;
        startMore();
        const outcomes: LibraryAnalysisOutcome[] = [];
        for (const [index, { id }] of batch.entries()) {
          outcomes.push(await this.toOutcome(id, answers[index], library));
        }
        yield outcomes;
      }
    } finally {
      stop.abort();
    }
  }

  private async toOutcome(id: string, answer: BookmarkAnswer, library: LibraryContext): Promise<LibraryAnalysisOutcome> {
    const { summary, category, tags } = answer.fields;
    try {
      if (!summary && !category && !tags?.length) throw answer.error;
      const { categoryId, newCategories } = await this.resolveCategory(category, library);
      return { id, result: { description: summary ?? "", categoryId, tags: tags ?? [], newCategories } };
    } catch (error) {
      return { id, error: new Error(getAgentErrorMessage(error), { cause: error }) };
    }
  }

  /** The category of that name, created if there is none. */
  private async resolveCategory(
    name: string | undefined, library: LibraryContext,
  ): Promise<Pick<LibraryAnalysisResult, "categoryId" | "newCategories">> {
    if (!name) return { categoryId: null, newCategories: [] };
    const match = matchCategoryByName(name, library.categories);
    if (match.matched) return { categoryId: match.categoryId, newCategories: [] };
    const created = await createAIRecommendedCategory(name, library.categories);
    library.addCategories(created.newCategories);
    return created;
  }
}

export const libraryAnalysisService = new LibraryAnalysisService();
