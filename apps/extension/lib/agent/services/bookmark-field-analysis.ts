import { HarnessError } from "@pi-web-harness/protocol";
import type { AIScenario } from "@/types";
import type { BookmarkAnalysisPromptInput } from "../prompts";
import type { BookmarkField } from "../bookmark-field-output";
import { getAgentErrorMessage } from "../errors";
import { runAgentTask } from "../harness/run-task";
import { analyzeBookmarkFieldTask } from "./bookmark-analysis-tasks";

/** The harness puts the reason after this prefix; without it the whole message is shown. */
const INVALID_RESULT_PREFIX = /^Task "[^"]+" returned an invalid result: /;

const FIELD_NAMES: Record<BookmarkField, { zh: string; en: string }> = {
  title: { zh: "标题", en: "title" },
  summary: { zh: "摘要", en: "summary" },
  category: { zh: "分类", en: "category" },
  tags: { zh: "标签", en: "tags" },
};

/**
 * Ask for one bookmark field as plain text. A reply that breaks the field's
 * rules is retried once by the harness; the error says which field failed.
 *
 * Example:
 * ```ts
 * const tags = await analyzeBookmarkField(promptInput, "tags", 0.2) as string[];
 * ```
 */
export async function analyzeBookmarkField(
  input: BookmarkAnalysisPromptInput,
  field: BookmarkField,
  temperature: number,
  signal?: AbortSignal,
  options: { smallModelMode?: boolean; scenario?: AIScenario } = {},
): Promise<string | string[]> {
  const name = FIELD_NAMES[field][input.language];
  signal?.throwIfAborted();
  try {
    const value = await runAgentTask(
      analyzeBookmarkFieldTask,
      { ...input, ...options, field, temperature },
      signal,
    );
    signal?.throwIfAborted();
    return value;
  } catch (error) {
    signal?.throwIfAborted();
    const invalid = error instanceof HarnessError && error.code === "INVALID_TASK_OUTPUT";
    const detail = invalid
      ? error.message.replace(INVALID_RESULT_PREFIX, "")
      : getAgentErrorMessage(error, input.language === "zh" ? undefined : "AI request failed");
    if (input.language === "zh") {
      throw new Error(`${name}${invalid ? "校验失败" : "请求失败"}：${detail}`, { cause: error });
    }
    throw new Error(`${invalid ? `Invalid ${name}` : `Request for ${name} failed`}: ${detail}`, { cause: error });
  }
}
