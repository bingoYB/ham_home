import { describe, expect, it, vi } from "vitest";
import type { LocalCategory } from "@/types";

vi.mock("@/lib/storage/bookmark-storage", () => ({ bookmarkStorage: {} }));
const { LibraryContext } = await import("../library-context");

const category = (id: string, name: string, parentId: string | null = null): LocalCategory => ({ id, name, parentId, order: 0, createdAt: 1 });
const categories = [category("design", "设计"), category("inspiration", "灵感素材", "design"), category("cooking", "Cooking"), category("travel", "旅行")];
const bookmarks = [
  { categoryId: "cooking", tags: ["Bread", "recipe"] },
  { categoryId: "cooking", tags: ["recipe"] },
  { categoryId: "travel", tags: ["Go", "recipe"] },
];

describe("LibraryContext", () => {
  it("offers every category as a path while there are few", () => {
    const library = new LibraryContext(categories, bookmarks);
    expect(library.pickCategoryPaths({ text: "", limit: 10 })).toEqual(["设计", "设计 > 灵感素材", "Cooking", "旅行"]);
  });

  it("keeps the categories a text mentions and those used most when there are many", () => {
    const library = new LibraryContext(categories, bookmarks);
    expect(library.pickCategoryPaths({ text: "一些灵感素材", limit: 2 })).toEqual(["设计 > 灵感素材", "Cooking"]);
  });

  it("offers tags the text mentions first, then the user's own, then those used most", () => {
    const library = new LibraryContext(categories, bookmarks, ["必读"]);
    expect(library.pickTags({ text: "How to bake bread, says Google", limit: 3 })).toEqual(["Bread", "必读", "recipe"]);
    expect(library.pickTags({ text: "How to bake bread, says Google", limit: 3, mentionedOnly: true })).toEqual(["Bread"]);
  });

  it("offers later requests what earlier answers brought in, in one spelling", () => {
    const library = new LibraryContext(categories, bookmarks);
    expect(library.learn({ category: "人工智能", tags: ["LLM", "RECIPE"] })).toEqual({ category: "人工智能", tags: ["LLM", "recipe"] });
    expect(library.learn({ category: "Cooking", tags: ["llm"] }).tags).toEqual(["LLM"]);
    expect(library.pickCategoryPaths({ text: "", limit: 10 })).toEqual(["设计", "设计 > 灵感素材", "Cooking", "旅行", "人工智能"]);
    expect(library.pickTags({ text: "a new LLM", limit: 1 })).toEqual(["LLM"]);

    library.addCategories([category("ai", "人工智能")]);
    expect(library.pickCategoryPaths({ text: "", limit: 10 })).toEqual(["设计", "设计 > 灵感素材", "Cooking", "旅行", "人工智能"]);
  });
});
