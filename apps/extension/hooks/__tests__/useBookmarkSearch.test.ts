import { describe, expect, it } from "vitest";
import type { CustomFilter, FilterCondition, LocalBookmark } from "@/types";
import { mergeBookmarkSearchResults } from "../useBookmarkSearch";

function bookmark(
  id: string,
  overrides: Partial<LocalBookmark> = {},
): LocalBookmark {
  return {
    id,
    url: `https://${id}.example.com`,
    title: id,
    description: "",
    categoryId: "dev",
    tags: [],
    hasSnapshot: false,
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

describe("mergeBookmarkSearchResults", () => {
  it("merges literal, full spelling, initials, and semantic matches in order", () => {
    const bookmarks = [
      bookmark("initials", { title: "重庆", createdAt: 500 }),
      bookmark("full-old", { title: "资料", createdAt: 100 }),
      bookmark("full-new", { title: "其他资料", createdAt: 200 }),
      bookmark("literal", { title: "CQ notes", createdAt: 10 }),
      bookmark("semantic", {}),
      bookmark("filtered-out", { categoryId: "other" }),
    ];

    const results = mergeBookmarkSearchResults({
      bookmarks,
      searchQuery: "CQ",
      pinyinMatches: {
        fullSpellingIds: ["full-old", "literal", "full-new", "filtered-out"],
        initialIds: ["initials", "full-new"],
      },
      semanticBookmarkIds: ["semantic", "initials", "semantic", "filtered-out"],
      selectedTags: [],
      selectedCategory: "dev",
      timeRange: { type: "all" },
      customFilter: null,
    });

    expect(results.map(({ id }) => id)).toEqual([
      "literal",
      "full-new",
      "full-old",
      "initials",
      "semantic",
    ]);
  });

  it("keeps all keyword matches first and appends thresholded semantic matches", () => {
    const bookmarks = [
      bookmark("keyword-new", {
        title: "React 文档",
        createdAt: 300,
      }),
      bookmark("semantic-only", {
        title: "Frontend reference",
        description: "组件设计资料",
        createdAt: 200,
      }),
      bookmark("keyword-old", {
        tags: ["react"],
        createdAt: 100,
      }),
      bookmark("filtered-out", {
        title: "React Native",
        categoryId: "mobile",
        createdAt: 400,
      }),
    ];

    const results = mergeBookmarkSearchResults({
      bookmarks,
      searchQuery: "react",
      semanticBookmarkIds: ["semantic-only", "keyword-old", "filtered-out"],
      selectedTags: [],
      selectedCategory: "dev",
      timeRange: { type: "all" },
      customFilter: null,
    });

    expect(results.map((item) => item.id)).toEqual([
      "keyword-new",
      "keyword-old",
      "semantic-only",
    ]);
  });

  it("filters bookmarks by content type (bookmark, image, text, all)", () => {
    const bookmarks = [
      bookmark("bm-1", { title: "普通网页书签 1" }),
      bookmark("bm-2", { title: "普通网页书签 2" }),
      bookmark("img-1", { title: "图片剪藏 1" }),
      bookmark("img-2", { title: "图片剪藏 2" }),
      bookmark("text-1", { title: "文本剪藏 1" }),
    ];

    const subjectIndex: Record<string, { type: "image" | "text" }> = {
      "img-1": { type: "image" },
      "img-2": { type: "image" },
      "text-1": { type: "text" },
    };

    // 默认/所有
    const allResults = mergeBookmarkSearchResults({
      bookmarks,
      searchQuery: "",
      semanticBookmarkIds: [],
      selectedTags: [],
      selectedCategory: "all",
      timeRange: { type: "all" },
      customFilter: null,
      contentType: "all",
      subjectIndex,
    });
    expect(allResults.map((b) => b.id)).toEqual([
      "bm-1",
      "bm-2",
      "img-1",
      "img-2",
      "text-1",
    ]);

    // 筛选书签 (bookmark)
    const bookmarkResults = mergeBookmarkSearchResults({
      bookmarks,
      searchQuery: "",
      semanticBookmarkIds: [],
      selectedTags: [],
      selectedCategory: "all",
      timeRange: { type: "all" },
      customFilter: null,
      contentType: "bookmark",
      subjectIndex,
    });
    expect(bookmarkResults.map((b) => b.id)).toEqual(["bm-1", "bm-2"]);

    // 筛选图片 (image)
    const imageResults = mergeBookmarkSearchResults({
      bookmarks,
      searchQuery: "",
      semanticBookmarkIds: [],
      selectedTags: [],
      selectedCategory: "all",
      timeRange: { type: "all" },
      customFilter: null,
      contentType: "image",
      subjectIndex,
    });
    expect(imageResults.map((b) => b.id)).toEqual(["img-1", "img-2"]);

    // 筛选文本 (text)
    const textResults = mergeBookmarkSearchResults({
      bookmarks,
      searchQuery: "",
      semanticBookmarkIds: [],
      selectedTags: [],
      selectedCategory: "all",
      timeRange: { type: "all" },
      customFilter: null,
      contentType: "text",
      subjectIndex,
    });
    expect(textResults.map((b) => b.id)).toEqual(["text-1"]);
  });

  it("combines content type filter with keyword search and category filter", () => {
    const bookmarks = [
      bookmark("bm-dev", { title: "React Guide", categoryId: "dev" }),
      bookmark("img-dev", { title: "React Architecture Diagram", categoryId: "dev" }),
      bookmark("img-design", { title: "UI Mockup", categoryId: "design" }),
      bookmark("text-dev", { title: "React Hook quote", categoryId: "dev" }),
    ];

    const subjectIndex: Record<string, { type: "image" | "text" }> = {
      "img-dev": { type: "image" },
      "img-design": { type: "image" },
      "text-dev": { type: "text" },
    };

    const results = mergeBookmarkSearchResults({
      bookmarks,
      searchQuery: "React",
      semanticBookmarkIds: [],
      selectedTags: [],
      selectedCategory: "dev",
      timeRange: { type: "all" },
      customFilter: null,
      contentType: "image",
      subjectIndex,
    });

    expect(results.map((b) => b.id)).toEqual(["img-dev"]);
  });
});

describe("includeSubCategories", () => {
  const categories = [
    { id: "design", name: "design", parentId: null, order: 0, createdAt: 0 },
    { id: "inspiration", name: "inspiration", parentId: "design", order: 0, createdAt: 0 },
    { id: "dev", name: "dev", parentId: null, order: 1, createdAt: 0 },
  ];
  const bookmarks = [
    bookmark("in-design", { categoryId: "design" }),
    bookmark("in-child", { categoryId: "inspiration" }),
    bookmark("in-dev", { categoryId: "dev" }),
    bookmark("loose", { categoryId: null }),
  ];

  function run(selectedCategory: string, includeSubCategories: boolean): string[] {
    return mergeBookmarkSearchResults({
      bookmarks,
      searchQuery: "",
      semanticBookmarkIds: [],
      selectedTags: [],
      selectedCategory,
      timeRange: { type: "all" },
      customFilter: null,
      categories,
      includeSubCategories,
    })
      .map((item) => item.id)
      .sort();
  }

  it("keeps matching only the exact category by default", () => {
    expect(run("design", false)).toEqual(["in-design"]);
  });

  it("also matches bookmarks in sub-categories when enabled", () => {
    expect(run("design", true)).toEqual(["in-child", "in-design"]);
  });

  it("does not widen a leaf category", () => {
    expect(run("inspiration", true)).toEqual(["in-child"]);
  });

  it("leaves the all and uncategorized selections untouched", () => {
    expect(run("all", true)).toEqual(["in-child", "in-design", "in-dev", "loose"]);
    expect(run("uncategorized", true)).toEqual(["loose"]);
  });
});

describe("自定义筛选器的 createdAt 条件", () => {
  // 不带时区后缀的日期时间串按本地时间解析，和筛选里的整天换算保持一致
  const at = (local: string) => new Date(local).getTime();

  const bookmarks = [
    bookmark("before", { createdAt: at("2026-09-10T12:00:00") }),
    bookmark("same-day-early", { createdAt: at("2026-09-15T00:00:00") }),
    bookmark("same-day-late", { createdAt: at("2026-09-15T23:59:00") }),
    bookmark("after", { createdAt: at("2026-09-20T12:00:00") }),
  ];

  function run(condition: FilterCondition): string[] {
    const customFilter: CustomFilter = {
      id: "cf",
      name: "cf",
      conditions: [condition],
      createdAt: 0,
      updatedAt: 0,
    };
    return mergeBookmarkSearchResults({
      bookmarks,
      searchQuery: "",
      semanticBookmarkIds: [],
      selectedTags: [],
      selectedCategory: "all",
      timeRange: { type: "all" },
      customFilter,
    }).map((item) => item.id);
  }

  it("equals 命中当天任意时刻", () => {
    expect(
      run({ field: "createdAt", operator: "equals", value: "2026-09-15" }),
    ).toEqual(["same-day-late", "same-day-early"]);
  });

  it("notEquals 排除整天", () => {
    expect(
      run({ field: "createdAt", operator: "notEquals", value: "2026-09-15" }),
    ).toEqual(["after", "before"]);
  });

  it("greaterThan 从当天结束之后算起", () => {
    expect(
      run({ field: "createdAt", operator: "greaterThan", value: "2026-09-15" }),
    ).toEqual(["after"]);
  });

  it("lessThan 到当天开始之前为止", () => {
    expect(
      run({ field: "createdAt", operator: "lessThan", value: "2026-09-15" }),
    ).toEqual(["before"]);
  });

  it("也接受毫秒时间戳字符串", () => {
    expect(
      run({
        field: "createdAt",
        operator: "equals",
        value: String(at("2026-09-15T08:30:00")),
      }),
    ).toEqual(["same-day-late", "same-day-early"]);
  });

  it("值不是有效日期时不参与过滤", () => {
    expect(run({ field: "createdAt", operator: "equals", value: "" })).toEqual([
      "after",
      "same-day-late",
      "same-day-early",
      "before",
    ]);
    expect(
      run({ field: "createdAt", operator: "equals", value: "2026-02-31" }),
    ).toEqual(["after", "same-day-late", "same-day-early", "before"]);
  });
});
