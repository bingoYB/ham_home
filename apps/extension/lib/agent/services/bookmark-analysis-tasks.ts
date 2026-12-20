import type { TaskDefinition } from "@pi-web-harness/runtime-host";
import type { PageContent } from "@/types";
import { parseBookmarkFieldOutput, type BookmarkField } from "../bookmark-field-output";
import {
  bookmarkAnalysisOutputSchema,
  buildBookmarkAnalysisPrompt,
  buildBookmarkAnalysisSystemPrompt,
  truncate,
  type BookmarkAnalysisOutput,
  type BookmarkAnalysisPromptInput,
} from "../prompts";
import {
  BOOKMARK_FIELD_TOKEN_LIMITS,
  buildBookmarkFieldPrompt,
  buildBookmarkFieldSystemPrompt,
} from "../prompts/bookmark-field-prompt";

/** What a bookmark analysis task takes: the prompt input and the sampling temperature. */
export interface AnalyzeBookmarkTaskInput extends BookmarkAnalysisPromptInput {
  temperature?: number;
}

export interface AnalyzeBookmarkFieldTaskInput extends AnalyzeBookmarkTaskInput {
  field: BookmarkField;
  /** Small-model mode caps each field's output tokens. */
  smallModelMode?: boolean;
}

/**
 * Page content as a task input: the HTML is not sent (the prompts never read
 * it), and long text is cut where the prompts would cut it anyway.
 */
export function toTaskPageContent(page: PageContent): PageContent {
  return {
    ...page,
    htmlContent: "",
    content: truncate(page.content, 12000),
    textContent: truncate(page.textContent, 12000),
  };
}

/** Harness task: one structured analysis of a page (title, summary, category, tags). */
export const analyzeBookmarkTask: TaskDefinition<AnalyzeBookmarkTaskInput, BookmarkAnalysisOutput> = {
  name: "analyzeBookmark",
  description: "Analyze a web page and return bookmark metadata.",
  outputSchema: bookmarkAnalysisOutputSchema,
  prepare: ({ temperature, ...input }) => ({
    systemPrompt: buildBookmarkAnalysisSystemPrompt(input.language),
    prompt: buildBookmarkAnalysisPrompt(input),
    temperature: temperature ?? 0.2,
    retries: 1,
  }),
};

function retrySentence(language: "zh" | "en", reason: string): string {
  return language === "zh"
    ? `上次输出的格式无效：${truncate(reason, 160)}。请改正这个问题，只输出指定字段。`
    : `The previous response had an invalid format: ${truncate(reason, 160)}. Correct this problem and answer only the requested field.`;
}

/**
 * Harness task: one field of a bookmark as plain text, for models that cannot
 * produce structured output. The reply is checked by the same rules as before
 * and the model is asked once more when it breaks them.
 */
export const analyzeBookmarkFieldTask: TaskDefinition<AnalyzeBookmarkFieldTaskInput, string | string[]> = {
  name: "analyzeBookmarkField",
  description: "Analyze one bookmark field as plain text.",
  prepare: ({ temperature, smallModelMode, field, ...input }) => ({
    systemPrompt: buildBookmarkFieldSystemPrompt(input.language, field),
    prompt: buildBookmarkFieldPrompt({ ...input, field, retry: false }),
    temperature: temperature ?? 0.2,
    maxTokens: smallModelMode ? BOOKMARK_FIELD_TOKEN_LIMITS[field] : undefined,
    retries: 1,
    retryPrompt: (reason) => retrySentence(input.language, reason),
    parse: (text) => {
      const parsed = parseBookmarkFieldOutput(text, field, input.language);
      if (parsed.error !== undefined) throw new Error(parsed.error);
      return parsed.value;
    },
  }),
};
