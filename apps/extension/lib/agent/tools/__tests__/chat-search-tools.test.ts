import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolContext } from "@pi-web-harness/runtime-host";
import { parseSourcesDetails } from "../../agent-sources";
import { createChatSearchTools, readSearchState, SEARCH_STATE_KEY } from "../chat-search-tools";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  bookmarks: new Map([
    ["b1", { id: "b1", title: "React docs", url: "https://react.dev", tags: [], categoryId: null, createdAt: 0 }],
    ["b2", { id: "b2", title: "Vue docs", url: "https://vuejs.org", tags: [], categoryId: null, createdAt: 0 }],
  ]),
}));

vi.mock("@/lib/storage", () => ({
  bookmarkStorage: {
    getCategories: vi.fn().mockResolvedValue([]),
    getBookmarkById: vi.fn(async (id: string) => mocks.bookmarks.get(id) ?? null),
  },
  configStorage: {},
}));

vi.mock("@/lib/search/hybrid-retriever", () => ({
  hybridRetriever: {
    isSemanticAvailable: vi.fn(async () => false),
    search: mocks.search,
  },
}));

/** Session data as the harness keeps it: JSON values by key. */
function createContext(): ToolContext {
  const values = new Map<string, unknown>();
  return {
    sessionId: "s1",
    runId: "r1",
    data: {
      get: (key: string) => values.get(key),
      set: (key: string, value: unknown) => {
        values.set(key, JSON.parse(JSON.stringify(value)));
      },
    },
  } as unknown as ToolContext;
}

function tool(name: string) {
  const found = createChatSearchTools().find((item) => item.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found;
}

describe("createChatSearchTools", () => {
  beforeEach(() => {
    mocks.search.mockReset();
  });

  it("does not register the legacy help content tool", () => {
    const toolNames = createChatSearchTools().map((item) => item.name);

    expect(toolNames).not.toContain("get_help_content");
    expect(toolNames).toContain("get_extension_shortcuts");
  });

  it("keeps the conversation's search state in the session data", async () => {
    const context = createContext();
    mocks.search.mockResolvedValueOnce({
      items: [{ bookmarkId: "b1", score: 0.9 }],
      total: 1,
      usedSemantic: false,
      usedKeyword: true,
    });

    await tool("search_bookmarks").execute({ query: "docs", filters: { timeRangeDays: 7 } }, context);

    expect(readSearchState(context)).toMatchObject({
      lastQuery: "docs",
      filters: { timeRangeDays: 7, retrievalMode: "hybrid" },
      seenBookmarkIds: ["b1"],
      lastSelectedBookmarkIds: ["b1"],
    });
    expect(context.data.get(SEARCH_STATE_KEY)).toBeDefined();
  });

  it("continues the same search without the bookmarks already shown", async () => {
    const context = createContext();
    mocks.search
      .mockResolvedValueOnce({ items: [{ bookmarkId: "b1", score: 0.9 }], total: 2 })
      .mockResolvedValueOnce({ items: [{ bookmarkId: "b2", score: 0.5 }], total: 2 });

    await tool("search_bookmarks").execute({ query: "docs" }, context);
    await tool("continue_search").execute({}, context);

    expect(mocks.search.mock.calls[1][0]).toBe("docs");
    expect(mocks.search.mock.calls[1][1].excludeIds).toEqual(["b1"]);
    expect(readSearchState(context).seenBookmarkIds).toEqual(["b1", "b2"]);
  });

  it("hands the found bookmarks to the chat, not to the model", async () => {
    mocks.search.mockResolvedValueOnce({ items: [{ bookmarkId: "b1", score: 0.9 }], total: 1 });
    const searchTool = tool("search_bookmarks");

    const output = await searchTool.execute({ query: "react" }, createContext());

    expect(JSON.stringify(output)).not.toContain("hamhome.sources");
    expect(parseSourcesDetails(searchTool.details?.(output))).toEqual([
      { bookmarkId: "b1", title: "React docs", url: "https://react.dev", score: 0.9 },
    ]);
  });

  it("starts from an empty state without a session (task calls)", async () => {
    mocks.search.mockResolvedValueOnce({ items: [], total: 0 });

    await expect(tool("search_bookmarks").execute({ query: "x" })).resolves.toMatchObject({ total: 0 });
    expect(readSearchState(undefined)).toEqual({ filters: {}, seenBookmarkIds: [], lastSelectedBookmarkIds: [] });
  });
});
