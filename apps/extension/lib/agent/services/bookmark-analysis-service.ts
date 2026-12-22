import type {
  AIScenario,
  AnalysisResult,
  LocalCategory,
  PageContent,
} from "@/types";
import {
  bookmarkAnalysisResultSchema,
  type BookmarkAnalysisPromptInput,
} from "../prompts";
import { getAgentErrorMessage } from "../errors";
import { readAIPreferences } from "../ai-preferences";
import { runAgentTask } from "../harness/run-task";
import { analyzeBookmarkTask, toTaskPageContent } from "./bookmark-analysis-tasks";
import { analyzeBookmarkWithSmallModel } from "./small-model-bookmark-analysis";

export interface EnhancedAnalyzeInput {
  pageContent: PageContent;
  /** What the analysis is for, which decides the model. Default: saving a page. */
  scenario?: AIScenario;
  userCategories?: LocalCategory[];
  existingTags?: string[];
  signal?: AbortSignal;
}

/** Analyzes one page, as when it is saved. `libraryAnalysisService` is the one for many bookmarks. */
class BookmarkAnalysisService {
  async analyzeBookmark(input: EnhancedAnalyzeInput): Promise<AnalysisResult> {
    input.signal?.throwIfAborted();
    const scenario = input.scenario ?? "save";
    const preferences = await readAIPreferences(scenario);

    try {
      const promptInput: BookmarkAnalysisPromptInput = {
        language: preferences.language,
        pageContent: toTaskPageContent(input.pageContent),
        userCategories: input.userCategories,
        existingTags: input.existingTags,
        presetTags: preferences.presetTags,
      };
      const temperature = preferences.temperature ?? 0.2;
      const output = preferences.smallModelMode
        ? await analyzeBookmarkWithSmallModel(promptInput, temperature, input.signal, scenario)
        : bookmarkAnalysisResultSchema.parse(
            await runAgentTask(analyzeBookmarkTask, { ...promptInput, temperature, scenario }, input.signal),
          );

      return {
        title: output.title.trim(),
        summary: output.summary.trim(),
        category: output.category.trim(),
        tags: [...new Set(output.tags.map((tag) => tag.trim()).filter(Boolean))],
      };
    } catch (error) {
      input.signal?.throwIfAborted();
      throw new Error(getAgentErrorMessage(error, "书签分析失败"));
    }
  }
}

export const bookmarkAnalysisService = new BookmarkAnalysisService();
