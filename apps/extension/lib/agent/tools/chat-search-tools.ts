import type { ToolContext } from "@pi-web-harness/runtime-host";
import { createLogger } from "@hamhome/utils";
import { bookmarkStorage, configStorage } from "@/lib/storage";
import { hybridRetriever } from "@/lib/search/hybrid-retriever";
import { getExtensionShortcuts } from "@/utils/browser-api";
import type {
  ConversationIntent,
  LocalBookmark,
  LocalCategory,
  RetrievalMode,
  SearchFilters,
  SearchResult,
} from "@/types";
import { AGENT_SOURCES_KIND, type AgentSourcesDetails } from "../agent-sources";
import type { AgentToolDefinition as AgentTool, JsonSchema } from "./tool-types";

const logger = createLogger({ namespace: "AgentChatSearchTools" });

type Language = "zh" | "en";

/** Key of the search state in the session's data (`ToolContext.data`). */
export const SEARCH_STATE_KEY = "hamhome.search";

/** Seen ids kept per session, so the state stays far below the 64 KiB data limit. */
const MAX_SEEN_IDS = 500;

/**
 * Search state of one conversation, kept with the session by the harness so
 * that follow-up questions ("show me more", "only from last week") refine it.
 */
export interface AgentSearchState {
  filters: SearchFilters;
  seenBookmarkIds: string[];
  lastSelectedBookmarkIds: string[];
  lastIntent?: ConversationIntent;
  lastQuery?: string;
}

function createInitialSearchState(): AgentSearchState {
  return { filters: {}, seenBookmarkIds: [], lastSelectedBookmarkIds: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/**
 * Read the search state of a conversation. A task has no session, so its
 * tool calls start from an empty state each time.
 */
export function readSearchState(context?: ToolContext): AgentSearchState {
  const stored = context?.data.get(SEARCH_STATE_KEY);
  if (!isRecord(stored)) return createInitialSearchState();
  return {
    filters: isRecord(stored.filters) ? (stored.filters as SearchFilters) : {},
    seenBookmarkIds: stringArray(stored.seenBookmarkIds),
    lastSelectedBookmarkIds: stringArray(stored.lastSelectedBookmarkIds),
    lastIntent: typeof stored.lastIntent === "string" ? (stored.lastIntent as ConversationIntent) : undefined,
    lastQuery: typeof stored.lastQuery === "string" ? stored.lastQuery : undefined,
  };
}

function writeSearchState(context: ToolContext | undefined, state: AgentSearchState): void {
  context?.data.set(SEARCH_STATE_KEY, {
    ...state,
    seenBookmarkIds: state.seenBookmarkIds.slice(-MAX_SEEN_IDS),
  });
}

function resolveRetrievalMode(filters: SearchFilters): RetrievalMode {
  if (filters.retrievalMode) {
    return filters.retrievalMode;
  }

  if (filters.semantic === false) {
    return "keyword";
  }

  return "hybrid";
}

function normalizeFilters(filters: SearchFilters): SearchFilters {
  const retrievalMode = resolveRetrievalMode(filters);
  return {
    ...filters,
    retrievalMode,
    semantic: retrievalMode !== "keyword",
  };
}

function truncate(text: string | undefined, maxLength: number): string {
  return (text || "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "unknown";
  }
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

async function getBookmarksByIds(ids: string[]): Promise<LocalBookmark[]> {
  const bookmarks = await Promise.all(
    ids.map((id) => bookmarkStorage.getBookmarkById(id)),
  );

  return bookmarks.filter((bookmark): bookmark is LocalBookmark => !!bookmark);
}

async function resolveCategoriesMap(): Promise<Map<string, LocalCategory>> {
  const categories = await bookmarkStorage.getCategories();
  return new Map(categories.map((category) => [category.id, category]));
}

interface SearchExecution {
  query: string;
  filters: SearchFilters;
  bookmarks: LocalBookmark[];
  searchResult: SearchResult;
}

async function performSearch(
  context: ToolContext | undefined,
  input: {
    query?: string;
    topK?: number;
    filters?: Partial<SearchFilters>;
    excludeSeen?: boolean;
  },
): Promise<SearchExecution> {
  const state = readSearchState(context);
  const query = input.query?.trim() || state.lastQuery || "";
  const filters = normalizeFilters({
    ...state.filters,
    ...(input.filters || {}),
  });
  const retrievalMode = resolveRetrievalMode(filters);
  const enableSemantic =
    retrievalMode !== "keyword" &&
    query.trim().length > 0 &&
    (await hybridRetriever.isSemanticAvailable());
  const enableKeyword = retrievalMode !== "semantic";
  const excludeIds = input.excludeSeen
    ? Array.from(new Set([...state.seenBookmarkIds, ...state.lastSelectedBookmarkIds]))
    : [];

  const searchResult = await hybridRetriever.search(query, {
    topK: input.topK || 10,
    filters,
    excludeIds,
    enableSemantic,
    enableKeyword,
  });

  const bookmarkIds = searchResult.items.map((item) => item.bookmarkId);
  const bookmarks = await getBookmarksByIds(bookmarkIds);

  writeSearchState(context, {
    filters,
    lastQuery: query,
    lastIntent: "query",
    lastSelectedBookmarkIds: bookmarkIds,
    seenBookmarkIds: [...new Set([...state.seenBookmarkIds, ...bookmarkIds])],
  });

  return { query, filters, bookmarks, searchResult };
}

/** The bookmarks a search found, as the chat shows them under the answer. */
function searchSources(execution: SearchExecution): AgentSourcesDetails {
  const scores = new Map(execution.searchResult.items.map((item) => [item.bookmarkId, item.score]));
  return {
    kind: AGENT_SOURCES_KIND,
    sources: execution.bookmarks.map((bookmark) => ({
      bookmarkId: bookmark.id,
      title: bookmark.title,
      url: bookmark.url,
      score: scores.get(bookmark.id),
    })),
  };
}

function buildStatisticsOutput(
  bookmarks: LocalBookmark[],
  categories: Map<string, LocalCategory>,
  language: Language,
  timeRangeDays: number,
) {
  const byCategory = new Map<string, number>();
  const byDomain = new Map<string, number>();
  const byTag = new Map<string, number>();
  const byDate = new Map<string, number>();
  const uncategorized = language === "zh" ? "未分类" : "Uncategorized";

  for (const bookmark of bookmarks) {
    const categoryName = bookmark.categoryId
      ? categories.get(bookmark.categoryId)?.name || uncategorized
      : uncategorized;
    byCategory.set(categoryName, (byCategory.get(categoryName) || 0) + 1);
    byDomain.set(extractDomain(bookmark.url), (byDomain.get(extractDomain(bookmark.url)) || 0) + 1);
    byDate.set(formatDate(bookmark.createdAt), (byDate.get(formatDate(bookmark.createdAt)) || 0) + 1);

    for (const tag of bookmark.tags) {
      byTag.set(tag, (byTag.get(tag) || 0) + 1);
    }
  }

  return {
    summary:
      language === "zh"
        ? `最近 ${timeRangeDays} 天共找到 ${bookmarks.length} 条书签。`
        : `Found ${bookmarks.length} bookmarks in the last ${timeRangeDays} days.`,
    total: bookmarks.length,
    topCategories: Array.from(byCategory.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5),
    topDomains: Array.from(byDomain.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5),
    topTags: Array.from(byTag.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5),
    byDate: Array.from(byDate.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-7),
    sampleBookmarkIds: bookmarks.slice(0, 10).map((bookmark) => bookmark.id),
  };
}

const emptyParameters: JsonSchema = {
  type: "object",
  properties: {},
};

const filterParameters: JsonSchema = {
  type: "object",
  properties: {
    categoryId: {},
    tagsAny: { type: "array", items: { type: "string" } },
    domain: {},
    timeRangeDays: {},
    includeContent: { type: "boolean" },
    retrievalMode: { type: "string", enum: ["hybrid", "semantic", "keyword"] },
    semantic: { type: "boolean" },
  },
};

/** Parameters the model sometimes puts at the root instead of under `filters`. */
function rescueFilters(input: Record<string, unknown>): Partial<SearchFilters> {
  const filters = { ...(isRecord(input.filters) ? input.filters : {}) } as Partial<SearchFilters>;
  if (typeof input.retrievalMode === "string") filters.retrievalMode = input.retrievalMode as RetrievalMode;
  if (typeof input.semantic === "boolean") filters.semantic = input.semantic;
  if (typeof input.timeRangeDays === "number") filters.timeRangeDays = input.timeRangeDays;
  return filters;
}

type ToolOutputWithSources = { sources?: AgentSourcesDetails };

/** Share the sources with the chat, and keep them out of what the model reads. */
function withSources<T extends object>(output: T, sources: AgentSourcesDetails): T & ToolOutputWithSources {
  Object.defineProperty(output, "sources", { value: sources, enumerable: false });
  return output as T & ToolOutputWithSources;
}

const sourcesOf = (output: unknown) => (output as ToolOutputWithSources | undefined)?.sources ?? null;

/**
 * 创建对话搜索工具。工具本身无状态，同一会话内的筛选条件、已展示的书签等保存在
 * harness 会话数据里（`ToolContext.data`），由后续的追问继续使用。
 */
export function createChatSearchTools(): AgentTool[] {
  const tools: AgentTool[] = [
    {
      name: "search_bookmarks",
      description:
        "Search bookmarks using keyword and semantic retrieval. Use this for most bookmark lookup questions.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          topK: { type: "number" },
          filters: filterParameters,
        },
      },
      metadata: { readOnly: true, riskLevel: "low" },
      details: sourcesOf,
      async execute(input: Record<string, unknown>, context) {
        const [execution, categoriesMap] = await Promise.all([
          performSearch(context, {
            query: typeof input.query === "string" ? input.query : undefined,
            topK: typeof input.topK === "number" ? input.topK : undefined,
            filters: rescueFilters(input),
          }),
          resolveCategoriesMap(),
        ]);

        return withSources(
          {
            query: execution.query,
            filters: execution.filters,
            retrievalMode: resolveRetrievalMode(execution.filters),
            total: execution.searchResult.total,
            usedSemantic: execution.searchResult.usedSemantic,
            usedKeyword: execution.searchResult.usedKeyword,
            items: execution.bookmarks.map((bookmark, index) => ({
              rank: index + 1,
              bookmarkId: bookmark.id,
              title: bookmark.title,
              url: bookmark.url,
              categoryName: bookmark.categoryId
                ? categoriesMap.get(bookmark.categoryId)?.name || null
                : null,
              tags: bookmark.tags,
              description: truncate(bookmark.description, 180),
              score: execution.searchResult.items[index]?.score,
              matchReason: execution.searchResult.items[index]?.matchReason,
            })),
          },
          searchSources(execution),
        );
      },
    },
    {
      name: "continue_search",
      description:
        "Continue the current search and exclude bookmarks that were already shown before.",
      parameters: {
        type: "object",
        properties: {
          topK: { type: "number" },
        },
      },
      metadata: { readOnly: true, riskLevel: "low" },
      details: sourcesOf,
      async execute(input: { topK?: number }, context) {
        const execution = await performSearch(context, {
          topK: input.topK || 10,
          excludeSeen: true,
        });

        return withSources(
          {
            query: execution.query,
            filters: execution.filters,
            retrievalMode: resolveRetrievalMode(execution.filters),
            total: execution.searchResult.total,
            items: execution.bookmarks.map((bookmark) => ({
              bookmarkId: bookmark.id,
              title: bookmark.title,
              url: bookmark.url,
            })),
          },
          searchSources(execution),
        );
      },
    },
    {
      name: "apply_filter",
      description:
        "Apply or refine structured filters such as time range, category, tags, domain, or semantic-only mode.",
      parameters: {
        type: "object",
        properties: {
          filters: filterParameters,
          topK: { type: "number" },
        },
        required: ["filters"],
      },
      metadata: { readOnly: true, riskLevel: "low" },
      details: sourcesOf,
      async execute(input: Record<string, unknown>, context) {
        const execution = await performSearch(context, {
          filters: rescueFilters(input),
          topK: typeof input.topK === "number" ? input.topK : undefined,
        });

        return withSources(
          {
            query: execution.query,
            filters: execution.filters,
            retrievalMode: resolveRetrievalMode(execution.filters),
            total: execution.searchResult.total,
            items: execution.bookmarks.map((bookmark) => ({
              bookmarkId: bookmark.id,
              title: bookmark.title,
              url: bookmark.url,
            })),
          },
          searchSources(execution),
        );
      },
    },
    {
      name: "get_bookmarks_by_ids",
      description:
        "Fetch full bookmark details for specific bookmark ids after search results are known.",
      parameters: {
        type: "object",
        properties: {
          ids: { type: "array", items: { type: "string" } },
        },
        required: ["ids"],
        additionalProperties: false,
      },
      metadata: { readOnly: true, riskLevel: "low" },
      async execute(input: { ids: string[] }) {
        const [bookmarks, categoriesMap] = await Promise.all([
          getBookmarksByIds(input.ids),
          resolveCategoriesMap(),
        ]);
        return bookmarks.map((bookmark) => ({
          bookmarkId: bookmark.id,
          title: bookmark.title,
          url: bookmark.url,
          description: truncate(bookmark.description, 240),
          content: truncate(bookmark.content, 800),
          tags: bookmark.tags,
          categoryName: bookmark.categoryId
            ? categoriesMap.get(bookmark.categoryId)?.name || null
            : null,
          createdAt: bookmark.createdAt,
        }));
      },
    },
    {
      name: "get_categories",
      description: "List the current bookmark categories for category-aware answers.",
      parameters: emptyParameters,
      metadata: { readOnly: true, riskLevel: "low" },
      async execute() {
        const categoriesMap = await resolveCategoriesMap();
        return Array.from(categoriesMap.values()).map((category) => ({
          id: category.id,
          name: category.name,
          parentId: category.parentId,
          icon: category.icon,
        }));
      },
    },
    {
      name: "get_existing_tags",
      description: "List existing bookmark tags.",
      parameters: emptyParameters,
      metadata: { readOnly: true, riskLevel: "low" },
      async execute() {
        return bookmarkStorage.getAllTags();
      },
    },
    {
      name: "get_search_context",
      description:
        "Inspect the current conversation's search state and active filters before planning the next tool call.",
      parameters: emptyParameters,
      metadata: { readOnly: true, riskLevel: "low" },
      async execute(_input, context) {
        const state = readSearchState(context);
        return {
          lastQuery: state.lastQuery || "",
          lastIntent: state.lastIntent || "",
          workingFilters: state.filters,
          seenBookmarkCount: state.seenBookmarkIds.length,
          lastSelectedBookmarkIds: state.lastSelectedBookmarkIds,
        };
      },
    },
    {
      name: "get_extension_shortcuts",
      description: "Get extension keyboard shortcuts.",
      parameters: emptyParameters,
      metadata: { readOnly: true, riskLevel: "low" },
      async execute() {
        return getExtensionShortcuts();
      },
    },
    {
      name: "get_statistics",
      description: "Compute simple bookmark statistics for a recent time range.",
      parameters: {
        type: "object",
        properties: {
          timeRangeDays: { type: "number" },
        },
        additionalProperties: false,
      },
      metadata: { readOnly: true, riskLevel: "low" },
      details: sourcesOf,
      async execute(input: { timeRangeDays?: number }, context) {
        const timeRangeDays = input.timeRangeDays || 7;
        const cutoffTime = Date.now() - timeRangeDays * 24 * 60 * 60 * 1000;
        const [allBookmarks, categoriesMap, language] = await Promise.all([
          bookmarkStorage.getBookmarks({ isDeleted: false }),
          resolveCategoriesMap(),
          getChatSearchLanguage(),
        ]);
        const bookmarks = allBookmarks.filter((bookmark) => bookmark.createdAt >= cutoffTime);
        const output = buildStatisticsOutput(bookmarks, categoriesMap, language, timeRangeDays);

        const state = readSearchState(context);
        writeSearchState(context, {
          ...state,
          lastIntent: "statistics",
          lastSelectedBookmarkIds: output.sampleBookmarkIds,
        });
        const sample = bookmarks.slice(0, 10);
        return withSources(output, {
          kind: AGENT_SOURCES_KIND,
          sources: sample.map((bookmark) => ({
            bookmarkId: bookmark.id,
            title: bookmark.title,
            url: bookmark.url,
          })),
        });
      },
    },
  ];

  logger.debug("Chat search tools created", {
    toolNames: tools.map((tool) => tool.name),
  });

  return tools;
}

export async function getChatSearchLanguage(): Promise<Language> {
  const settings = await configStorage.getSettings();
  return (settings.language || "zh") as Language;
}
