import {
  bookmarkAnalysisResultSchema,
  type BookmarkAnalysisOutput,
  type BookmarkAnalysisPromptInput,
} from "../prompts";
import { analyzeBookmarkField } from "./bookmark-field-analysis";

/** Request each field separately, then validate the complete result before applying it. */
export async function analyzeBookmarkWithSmallModel(
  input: BookmarkAnalysisPromptInput,
  temperature: number,
  signal?: AbortSignal,
): Promise<BookmarkAnalysisOutput> {
  const options = { smallModelMode: true };
  const title = await analyzeBookmarkField(input, "title", temperature, signal, options);
  const summary = await analyzeBookmarkField(input, "summary", temperature, signal, options);
  const category = await analyzeBookmarkField(input, "category", temperature, signal, options);
  const tags = await analyzeBookmarkField(input, "tags", temperature, signal, options);
  return bookmarkAnalysisResultSchema.parse({ title, summary, category, tags });
}
