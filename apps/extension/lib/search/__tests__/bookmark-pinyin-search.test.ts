import { beforeEach, describe, expect, it, vi } from "vitest";
import { bookmarkStorage } from "@/lib/storage/bookmark-storage";
import type { LocalBookmark } from "@/types";
import { BookmarkPinyinSearch } from "../bookmark-pinyin-search";

vi.mock("@/lib/storage/bookmark-storage", () => ({
  bookmarkStorage: {
    getBookmarks: vi.fn(),
    watchBookmarks: vi.fn(),
  },
}));

const getBookmarks = vi.mocked(bookmarkStorage.getBookmarks);
const watchBookmarks = vi.mocked(bookmarkStorage.watchBookmarks);

function bookmark(id: string, overrides: Partial<LocalBookmark>): LocalBookmark {
  return {
    id,
    url: "https://example.com",
    title: "Reference",
    description: "",
    categoryId: null,
    tags: [],
    hasSnapshot: false,
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

describe("BookmarkPinyinSearch", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("matches all three metadata fields with full spelling and initials", async () => {
    getBookmarks.mockResolvedValue([
      bookmark("title", { title: "重庆旅游指南" }),
      bookmark("description", { description: "银行账户" }),
      bookmark("tag", { tags: ["资料归档"] }),
      bookmark("body-only", { content: "重庆旅游指南" }),
    ]);
    const search = new BookmarkPinyinSearch();

    expect((await search.search("Chóng Qìng")).fullSpellingIds).toEqual(["title"]);
    expect((await search.search("cq")).initialIds).toEqual(["title"]);
    expect((await search.search("lüyou")).fullSpellingIds).toEqual(["title"]);
    expect((await search.search("lvyou")).fullSpellingIds).toEqual(["title"]);
    expect((await search.search("yinhang")).fullSpellingIds).toEqual(["description"]);
    expect((await search.search("yh")).initialIds).toEqual(["description"]);
    expect((await search.search("ziliaoguidang")).fullSpellingIds).toEqual(["tag"]);
    expect((await search.search("zlgd")).initialIds).toEqual(["tag"]);
    expect(getBookmarks).toHaveBeenCalledExactlyOnceWith();
  });

  it("matches whole syllables within one field and gates short initials", async () => {
    getBookmarks.mockResolvedValue([
      bookmark("tag-boundary", { tags: ["重庆", "旅游"] }),
      bookmark("punctuation-boundary", { title: "重庆·旅游" }),
      bookmark("vowel", { title: "阿里" }),
    ]);
    const search = new BookmarkPinyinSearch();
    const noMatches = { fullSpellingIds: [], initialIds: [] };

    expect(await search.search("ongqing")).toEqual(noMatches);
    expect(await search.search("chongqinglvyou")).toEqual(noMatches);
    expect(await search.search("cql")).toEqual(noMatches);
    expect(await search.search("c")).toEqual(noMatches);
    expect((await search.search("a")).fullSpellingIds).toEqual(["vowel"]);
    expect(await search.search("重庆")).toEqual(noMatches);
  });

  it("reuses the metadata read and refreshes updated or deleted entries", async () => {
    const entry = bookmark("edited", { title: "重庆" });
    getBookmarks.mockResolvedValue([entry]);
    const search = new BookmarkPinyinSearch();
    const onChange = watchBookmarks.mock.calls[0][0];

    expect((await search.search("cq")).initialIds).toEqual(["edited"]);

    onChange([{ ...entry, title: "成都" }, bookmark("new", { title: "成都" })]);
    expect((await search.search("cq")).initialIds).toEqual([]);
    expect((await search.search("cd")).initialIds).toEqual(["edited", "new"]);

    onChange([{ ...entry, title: "成都", isDeleted: true }]);
    expect((await search.search("cd")).initialIds).toEqual([]);
    expect(getBookmarks).toHaveBeenCalledTimes(1);
  });

  it("prefers a metadata update received while the initial read is in flight", async () => {
    const oldEntry = bookmark("changed", { title: "重庆" });
    let finishRead!: (bookmarks: LocalBookmark[]) => void;
    getBookmarks.mockReturnValue(new Promise((resolve) => { finishRead = resolve; }));

    const search = new BookmarkPinyinSearch();
    const querying = search.search("cd");
    watchBookmarks.mock.calls[0][0]([{ ...oldEntry, title: "成都" }]);
    finishRead([oldEntry]);

    expect((await querying).initialIds).toEqual(["changed"]);
  });
});
