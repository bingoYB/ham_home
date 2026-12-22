import type { TaskDefinition } from "@pi-web-harness/runtime-host";
import type { PageContent } from "@/types";
import { parseBookmarkBatchOutput, type BatchFields } from "../bookmark-batch-output";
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
  buildBookmarkBatchPrompt,
  buildBookmarkBatchSystemPrompt,
  type BookmarkBatchPromptInput,
} from "../prompts/bookmark-batch-prompt";
import {
  BOOKMARK_FIELD_TOKEN_LIMITS,
  buildBookmarkFieldPrompt,
  buildBookmarkFieldSystemPrompt,
} from "../prompts/bookmark-field-prompt";
import type { ScenarioTaskInput } from "../task-scenarios";

/**
 * What a bookmark analysis task takes: the prompt input, the sampling
 * temperature, and the scenario it runs for, which decides its model.
 */
export interface AnalyzeBookmarkTaskInput extends BookmarkAnalysisPromptInput, ScenarioTaskInput {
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
  prepare: ({ temperature, scenario: _scenario, ...input }) => ({
    systemPrompt: buildBookmarkAnalysisSystemPrompt(input.language),
    prompt: buildBookmarkAnalysisPrompt(input),
    temperature: temperature ?? 0.2,
    retries: 1,
  }),
};

function retrySentence(language: "zh" | "en", reason: string): string {
  return language === "zh"
    ? `上次输出的格式无效：${truncate(reason, 160)}。请改正这个问题，只输出要求的内容。`
    : `The previous response had an invalid format: ${truncate(reason, 160)}. Correct this problem and answer only what was asked for.`;
}

/**
 * Harness task: one field of a bookmark as plain text, for models that cannot
 * produce structured output. The reply is checked by the same rules as before
 * and the model is asked once more when it breaks them.
 */
export const analyzeBookmarkFieldTask: TaskDefinition<AnalyzeBookmarkFieldTaskInput, string | string[]> = {
  name: "analyzeBookmarkField",
  description: "Analyze one bookmark field as plain text.",
  prepare: ({ temperature, scenario: _scenario, smallModelMode, field, ...input }) => ({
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

export interface AnalyzeBookmarkBatchTaskInput extends BookmarkBatchPromptInput, ScenarioTaskInput {
  temperature?: number;
  /** The most tokens of the answer. Default: the model's own limit. */
  maxTokens?: number;
}

/**
 * Harness task: several bookmarks in one request, for import and organizing.
 * The answer is numbered plain text, which every model can write and which
 * takes fewer tokens than JSON. What is missing in it stays missing: the caller
 * asks again for those bookmarks only, not for the whole batch.
 */
export const analyzeBookmarkBatchTask: TaskDefinition<AnalyzeBookmarkBatchTaskInput, BatchFields[]> = {
  name: "analyzeBookmarkBatch",
  description: "Analyze several bookmarks in one request as numbered plain text.",
  prepare: ({ temperature, maxTokens, scenario: _scenario, ...input }) => ({
    systemPrompt: buildBookmarkBatchSystemPrompt(input),
    prompt: buildBookmarkBatchPrompt(input),
    temperature: temperature ?? 0.2,
    maxTokens,
    retries: input.items.length > 1 ? 0 : 1,
    retryPrompt: (reason) => retrySentence(input.language, reason),
    parse: (text) => parseBookmarkBatchOutput(text, { ...input, count: input.items.length }),
  }),
};
