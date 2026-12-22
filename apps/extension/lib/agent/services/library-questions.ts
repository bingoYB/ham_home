import type { AIScenario, BookmarkOrganizeMode, PageContent } from "@/types";
import type { AIPreferences } from "../ai-preferences";
import type { BatchPlan } from "../batch-plan";
import { BATCH_FIELDS, type BatchFields } from "../bookmark-batch-output";
import { isInvalidAnswer } from "../errors";
import { runAgentTask } from "../harness/run-task";
import type { LibraryContext } from "../library-context";
import type { BookmarkBatchItem } from "../prompts/bookmark-batch-prompt";
import type { RequestGate } from "../request-gate";
import { analyzeBookmarkBatchTask } from "./bookmark-analysis-tasks";
import { analyzeBookmarkField } from "./bookmark-field-analysis";

const SCENARIO: AIScenario = "batch";
/** Small models choose categories and tags as well from the start of a page as from more of it. */
const SMALL_MODEL_HINT_LENGTH = 300;

export interface BookmarkAnswer {
  fields: BatchFields;
  /** Why fields are missing. */
  error?: unknown;
}

export interface LibraryQuestionsOptions {
  mode: BookmarkOrganizeMode;
  preferences: AIPreferences;
  plan: BatchPlan;
  library: LibraryContext;
  gate: RequestGate;
  signal: AbortSignal;
}

function toPageContent({ title, url, description = "", text }: BookmarkBatchItem, maxLength: number): PageContent {
  const content = (text || description).slice(0, maxLength);
  return { url, title, content, textContent: content, excerpt: description, htmlContent: "", favicon: "", metadata: {} };
}

/**
 * Asks AI about bookmarks, several at a time. A batch whose answer is
 * incomplete or that the provider refuses is asked again one bookmark at a
 * time, so that one page a model stumbles over costs the others nothing.
 *
 * Example:
 * ```ts
 * const questions = createLibraryQuestions({ mode: "all", preferences, plan, library, gate, signal });
 * const [answer] = await questions.ask([{ title: "React", url: "https://react.dev" }]);
 * ```
 */
export function createLibraryQuestions(options: LibraryQuestionsOptions) {
  const { mode, preferences, plan, library, gate, signal } = options;
  const { language, smallModelMode } = preferences;
  const temperature = preferences.temperature ?? 0.2;
  const wanted = BATCH_FIELDS[mode];
  let batchSize = plan.batchSize;

  const isComplete = ({ fields }: BookmarkAnswer) => wanted.every((field) => fields[field] !== undefined);

  /** Runs one request, for as long as a request may take. */
  async function withTimeout<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const timeout = AbortSignal.timeout(plan.requestTimeoutMs);
    try {
      return await request(AbortSignal.any([signal, timeout]));
    } catch (error) {
      if (!timeout.aborted || signal.aborted) throw error;
      const seconds = plan.requestTimeoutMs / 1000;
      throw new Error(
        language === "zh" ? `模型在 ${seconds} 秒内没有答完` : `The model did not finish its answer within ${seconds} seconds`,
        { cause: error },
      );
    }
  }

  function askTogether(items: readonly BookmarkBatchItem[]): Promise<BatchFields[]> {
    const text = items.map((item) => [item.title, item.description, item.text].join("\n")).join("\n");
    const input = {
      language,
      mode,
      items,
      categories: wanted.includes("category") ? library.pickCategoryPaths({ text, limit: plan.categoryLimit }) : [],
      tags: wanted.includes("tags") ? library.pickTags({ text, limit: plan.tagLimit }) : [],
      temperature,
      maxTokens: plan.maxTokens,
      scenario: SCENARIO,
    };
    return withTimeout((within) => runAgentTask(analyzeBookmarkBatchTask, input, within));
  }

  /** Fills in `known` one request at a time, going on where an earlier attempt stopped. */
  async function askFieldByField(item: BookmarkBatchItem, known: BatchFields): Promise<void> {
    let problem: unknown;
    // From a title alone, small models write a summary that repeats it or is made up.
    const fields = item.text || item.description ? wanted : wanted.filter((field) => field !== "summary");
    for (const field of fields) {
      if (known[field] !== undefined) continue;
      const pageContent = toPageContent(item, field === "summary" ? plan.excerptLength : SMALL_MODEL_HINT_LENGTH);
      const text = `${pageContent.title}\n${pageContent.content}`;
      const input = {
        language,
        pageContent,
        userCategories: field === "category" ? library.pickCategories({ text, limit: plan.categoryLimit }) : undefined,
        existingTags: field === "tags" ? library.pickTags({ text, limit: plan.tagLimit, mentionedOnly: true }) : undefined,
      };
      try {
        const value = await withTimeout((within) =>
          analyzeBookmarkField(input, field, temperature, within, { smallModelMode, scenario: SCENARIO }),
        );
        Object.assign(known, { [field]: value });
      } catch (error) {
        signal.throwIfAborted();
        // Another field may still work out. Any other failure would only repeat itself.
        if (!isInvalidAnswer(error)) throw error;
        problem ??= error;
      }
    }
    if (Object.keys(known).length === 0) throw problem;
  }

  async function attempt(items: readonly BookmarkBatchItem[], urgent = false): Promise<BookmarkAnswer[]> {
    const known: BatchFields = {};
    try {
      return await gate.run(async () => {
        if (smallModelMode) await askFieldByField(items[0], known);
        const answers = smallModelMode ? [known] : await askTogether(items);
        // Learned before the gate lets the next request go, which can then reuse a category of this answer.
        return answers.map((fields) => ({ fields: library.learn(fields) }));
      }, { urgent });
    } catch (error) {
      signal.throwIfAborted();
      return items.map(() => ({ fields: library.learn(known), error }));
    }
  }

  return {
    /** How many bookmarks to ask about next. Falls when the model cannot cope with that many. */
    get batchSize(): number {
      return batchSize;
    },

    /** One answer per bookmark, in the same order. Rejects only when the batch is cancelled. */
    async ask(items: readonly BookmarkBatchItem[]): Promise<BookmarkAnswer[]> {
      const answers = await attempt(items);
      if (items.length === 1) return answers;

      const open = answers.flatMap((answer, index) => (isComplete(answer) ? [] : [index]));
      if (open.length > items.length / 2) batchSize = Math.max(1, Math.floor(batchSize / 2));
      await Promise.all(
        open.map(async (index) => {
          const [alone] = await attempt([items[index]], true);
          // An answer about one bookmark cannot be mixed up with another, so it goes first.
          answers[index] = { fields: { ...answers[index].fields, ...alone.fields }, error: alone.error };
        }),
      );
      return answers;
    },
  };
}
