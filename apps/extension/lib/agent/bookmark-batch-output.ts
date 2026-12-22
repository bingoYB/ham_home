import type { BookmarkOrganizeMode } from "@/types";
import { parseBookmarkFieldOutput, type BookmarkField } from "./bookmark-field-output";

/** What a batch asks about a bookmark. Never its title: the bookmark keeps its own. */
export type BatchField = Exclude<BookmarkField, "title">;

/** The answer about one bookmark. A field the model left out or got wrong is missing. */
export interface BatchFields {
  summary?: string;
  category?: string;
  tags?: string[];
}

export const BATCH_FIELDS: Readonly<Record<BookmarkOrganizeMode, readonly BatchField[]>> = {
  all: ["summary", "category", "tags"],
  category: ["category"],
  tags: ["tags"],
};

export interface BatchOutputFormat {
  mode: BookmarkOrganizeMode;
  /** How many bookmarks were asked about. */
  count: number;
  /** The categories the model could choose from, as they were given to it. */
  categories: readonly string[];
  language: "zh" | "en";
}

/** Markdown a model may put around a line although it was not asked for any. */
const MARKUP = "[\\s*#>•-]*";
const BRACKETED_NUMBER = new RegExp(`^${MARKUP}[\\[【]\\s*(\\d{1,3})\\s*[\\]】][\\s*:：]*(.*)$`);
const NUMBER_ALONE = new RegExp(`^${MARKUP}(\\d{1,3})\\s*[.、:：)）]?[\\s*]*$`);
const LABELLED = new RegExp(`^${MARKUP}(摘要|summary|分类|category|标签|tags?)[\\s*]*[:：][\\s*]*(.*)$`, "i");
const FIELD_OF_LABEL: Readonly<Record<string, BatchField>> = {
  摘要: "summary", summary: "summary", 分类: "category", category: "category", 标签: "tags", tag: "tags", tags: "tags",
};

/** One category per bookmark: a model that names several gets its first. */
function pickCategory(value: string, categories: readonly string[]): string {
  const known = new Set(categories.map((category) => category.toLowerCase()));
  return known.has(value.trim().toLowerCase()) ? value : (value.split(/[,，、;；|\n]/)[0] ?? "");
}

/** Sorts the lines of an answer by bookmark and field. */
function collectLines(text: string, { mode, count }: BatchOutputFormat): Array<Partial<Record<BatchField, string>>> {
  const answers = Array.from({ length: count }, (): Partial<Record<BatchField, string>> => ({}));
  const onlyField = BATCH_FIELDS[mode].length === 1 ? BATCH_FIELDS[mode][0] : undefined;
  // An answer about a single bookmark needs no number.
  let current = count === 1 ? answers[0] : undefined;
  let field = onlyField;

  for (const line of text.split(/\r?\n/)) {
    let rest = line.trim();
    if (!rest) continue;
    const numbered = BRACKETED_NUMBER.exec(rest) ?? NUMBER_ALONE.exec(rest);
    if (numbered) {
      current = answers[Number(numbered[1]) - 1];
      field = onlyField;
      rest = numbered[2]?.trim() ?? "";
      if (!rest) continue;
    }
    const labelled = LABELLED.exec(rest);
    if (labelled) {
      field = FIELD_OF_LABEL[labelled[1].toLowerCase()];
      rest = labelled[2].trim();
    }
    if (current && field && rest) current[field] = current[field] ? `${current[field]}\n${rest}` : rest;
  }
  return answers;
}

/**
 * Reads the answer to a batch request: numbered bookmarks with one labelled
 * line per field. What is missing or breaks a field's rules is left out, so
 * one bad line costs one field and not the whole batch. Throws when nothing in
 * the answer can be used.
 *
 * Example:
 * ```ts
 * parseBookmarkBatchOutput("[1]\n摘要：讲解 Hooks。\n分类：前端\n标签：React, Hooks", { mode: "all", count: 1, categories: ["前端"], language: "zh" });
 * // [{ summary: "讲解 Hooks。", category: "前端", tags: ["React", "Hooks"] }]
 * ```
 */
export function parseBookmarkBatchOutput(raw: string, format: BatchOutputFormat): BatchFields[] {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "");
  let problem: string | undefined;

  const items = collectLines(text, format).map((lines): BatchFields => {
    const fields: BatchFields = {};
    for (const field of BATCH_FIELDS[format.mode]) {
      const line = lines[field];
      if (line === undefined) continue;
      const value = field === "category" ? pickCategory(line, format.categories) : line.replace(/\*+$/, "");
      const parsed = parseBookmarkFieldOutput(value, field, format.language);
      if (parsed.error !== undefined) problem ??= parsed.error;
      else Object.assign(fields, { [field]: parsed.value });
    }
    return fields;
  });

  if (items.some((fields) => Object.keys(fields).length > 0)) return items;
  throw new Error(problem ?? (format.language === "zh" ? "没有按编号和字段输出结果" : "The answer has no numbered results with labelled fields"));
}
