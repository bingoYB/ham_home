import { beforeEach, describe, expect, it, vi } from "vitest";
import { HarnessError } from "@pi-web-harness/protocol";
import type { PageContent } from "@/types";
import { analyzeBookmarkFieldTask, analyzeBookmarkTask } from "../bookmark-analysis-tasks";

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  createCategory: vi.fn(),
  matchCategory: vi.fn(() => ({ matched: false, categoryId: null })),
  preferences: {
    language: "zh" as "zh" | "en",
    temperature: 0.2 as number | undefined,
    presetTags: ["阅读"],
    smallModelMode: false,
  },
}));

vi.mock("../../harness/run-task", () => ({ runAgentTask: mocks.run }));
vi.mock("../../ai-preferences", () => ({
  readAIPreferences: vi.fn(async () => mocks.preferences),
}));
vi.mock("../../category-utils", () => ({
  createAIRecommendedCategory: mocks.createCategory,
  matchCategoryByName: mocks.matchCategory,
}));
vi.mock("../../fetch-page-content", () => ({
  fetchPageContentForAI: vi.fn(),
}));

const pageContent: PageContent = {
  url: "https://example.com/article",
  title: "Original title",
  content: "This page explains TypeScript.",
  textContent: "This page explains TypeScript.",
  htmlContent: "<p>This page explains TypeScript.</p>",
  excerpt: "A programming article",
  favicon: "",
  metadata: {},
  isReaderable: true,
};

const invalid = (detail: string) =>
  new HarnessError("INVALID_TASK_OUTPUT", `Task "analyzeBookmarkField" returned an invalid result: ${detail}`);

const signal = new AbortController().signal;

describe("bookmark analysis tasks", () => {
  it("asks for one structured result and leaves the HTML out", async () => {
    const request = await analyzeBookmarkTask.prepare(
      { language: "zh", pageContent: { ...pageContent, htmlContent: "" }, temperature: 0.3 },
      { signal },
    );
    expect(analyzeBookmarkTask.outputSchema).toMatchObject({ required: ["title", "summary", "category", "tags"] });
    expect(request.prompt).toContain("This page explains TypeScript.");
    expect(request.temperature).toBe(0.3);
    expect(request.retries).toBe(1);
  });

  it.each([
    ["title", 128], ["summary", 256], ["category", 96], ["tags", 96],
  ] as const)("asks for %s as plain text, capped only in small-model mode", async (field, limit) => {
    const small = await analyzeBookmarkFieldTask.prepare(
      { language: "zh", pageContent, field, smallModelMode: true },
      { signal },
    );
    const normal = await analyzeBookmarkFieldTask.prepare(
      { language: "zh", pageContent, field },
      { signal },
    );
    expect(analyzeBookmarkFieldTask.outputSchema).toBeUndefined();
    expect(small.prompt).toContain("This page explains TypeScript.");
    expect(small.maxTokens).toBe(limit);
    expect(normal.maxTokens).toBeUndefined();
    expect(small.retries).toBe(1);
    expect(small.systemPrompt).not.toContain("结构化");
  });

  it("checks a field reply by the field rules and tells the model what was wrong", async () => {
    const request = await analyzeBookmarkFieldTask.prepare(
      { language: "zh", pageContent, field: "category" },
      { signal },
    );
    expect(await request.parse?.("开发>前端")).toBe("开发 > 前端");
    expect(() => request.parse?.("分类：开发。这是一个编程网页。")).toThrow("包含不支持的字符“。”");
    expect(request.retryPrompt?.("包含不支持的字符“。”")).toContain("包含不支持的字符“。”");
  });

  it("parses tags from a numbered or JSON reply", async () => {
    const request = await analyzeBookmarkFieldTask.prepare(
      { language: "zh", pageContent, field: "tags" },
      { signal },
    );
    expect(await request.parse?.("1、TypeScript\n2、前端\n3、typescript")).toEqual(["TypeScript", "前端"]);
  });
});

describe("bookmark analysis service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.preferences.language = "zh";
    mocks.preferences.smallModelMode = false;
  });

  it("keeps one structured request for existing configurations", async () => {
    mocks.run.mockResolvedValue({ title: " 标题 ", summary: " 摘要 ", category: " 开发 ", tags: ["TS", "TS"] });
    const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");
    const result = await bookmarkAnalysisService.analyzeBookmark({ pageContent });

    expect(mocks.run).toHaveBeenCalledTimes(1);
    const [task, input] = mocks.run.mock.calls[0];
    expect(task.name).toBe("analyzeBookmark");
    expect(input).toMatchObject({ language: "zh", presetTags: ["阅读"], temperature: 0.2 });
    expect(input.pageContent.htmlContent).toBe("");
    expect(result).toEqual({ title: "标题", summary: "摘要", category: "开发", tags: ["TS"] });
  });

  it("requests each field separately in small-model mode and assembles the result", async () => {
    mocks.preferences.smallModelMode = true;
    const values: Record<string, string | string[]> = {
      title: "TypeScript 入门",
      summary: "介绍 TypeScript 的基础知识。",
      category: "开发 > 前端",
      tags: ["TypeScript", "前端"],
    };
    mocks.run.mockImplementation(async (_task, input) => values[input.field]);
    const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");
    const result = await bookmarkAnalysisService.analyzeBookmark({ pageContent });

    expect(mocks.run.mock.calls.map((call) => [call[0].name, call[1].field, call[1].smallModelMode])).toEqual([
      ["analyzeBookmarkField", "title", true],
      ["analyzeBookmarkField", "summary", true],
      ["analyzeBookmarkField", "category", true],
      ["analyzeBookmarkField", "tags", true],
    ]);
    expect(result).toEqual(values);
  });

  it("fails without creating a category when a field stays invalid", async () => {
    mocks.preferences.smallModelMode = true;
    mocks.run.mockImplementation(async (_task, input) => {
      if (input.field === "category") throw invalid("包含不支持的字符“。”. Model reply: 分类：这是一个关于编程的页面。");
      return "有效内容";
    });
    const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");

    await expect(bookmarkAnalysisService.analyzeBookmarkForLibrary({
      url: pageContent.url,
      title: pageContent.title,
      currentCategories: [],
    })).rejects.toThrow("分类校验失败：包含不支持的字符“。”. Model reply: 分类：这是一个关于编程的页面。");
    expect(mocks.createCategory).not.toHaveBeenCalled();
  });

  it.each(["category", "tags", "all", undefined] as const)(
    "limits applied metadata and category side effects for mode %s",
    async (mode) => {
      mocks.run.mockResolvedValue(
        mode === "category" ? "开发" : mode === "tags" ? ["新标签"] :
          { title: "标题", summary: "新摘要", category: "开发", tags: ["新标签"] },
      );
      mocks.createCategory.mockResolvedValue({ categoryId: "new-category", newCategories: [] });
      const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");
      const result = await bookmarkAnalysisService.analyzeBookmarkForLibrary({
        url: pageContent.url,
        title: pageContent.title,
        currentCategories: [],
        mode,
      });
      expect(result).toEqual({
        description: !mode || mode === "all" ? "新摘要" : "",
        categoryId: mode === "tags" ? null : "new-category",
        tags: mode === "category" ? [] : ["新标签"],
        newCategories: [],
      });
      expect(mocks.createCategory).toHaveBeenCalledTimes(mode === "tags" ? 0 : 1);
    },
  );

  it.each([
    { mode: "category" as const, smallModelMode: false },
    { mode: "tags" as const, smallModelMode: true },
  ])("requests only $mode with smallModelMode=$smallModelMode", async ({ mode, smallModelMode }) => {
    mocks.preferences.smallModelMode = smallModelMode;
    mocks.run.mockResolvedValue(mode === "category" ? "开发" : ["TypeScript"]);
    const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");
    const result = await bookmarkAnalysisService.analyzeBookmark({
      pageContent, mode, existingTags: ["TypeScript"],
    });

    expect(mocks.run).toHaveBeenCalledTimes(1);
    const [task, input] = mocks.run.mock.calls[0];
    expect(task.name).toBe("analyzeBookmarkField");
    expect(input).toMatchObject({ field: mode, smallModelMode });
    if (mode === "category") {
      expect(input.existingTags).toBeUndefined();
      expect(input.presetTags).toBeUndefined();
      expect(result.tags).toEqual([]);
    } else {
      expect(input.userCategories).toBeUndefined();
      expect(result.category).toBe("");
    }
  });

  it("keeps provider details when a field request fails", async () => {
    mocks.preferences.smallModelMode = true;
    mocks.run.mockRejectedValue(new HarnessError("TASK_FAILED", "404 Model qwen-test was not found"));
    const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");
    await expect(bookmarkAnalysisService.analyzeBookmark({ pageContent })).rejects.toThrow(
      "标题请求失败：404 Model qwen-test was not found",
    );
    expect(mocks.run).toHaveBeenCalledTimes(1);
  });

  it("reports validation details in English", async () => {
    mocks.preferences.language = "en";
    mocks.run.mockRejectedValue(invalid('Contains the unsupported character “:”. Model reply: dev:frontend'));
    const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");
    await expect(bookmarkAnalysisService.analyzeBookmark({ pageContent, mode: "category" })).rejects.toThrow(
      "Invalid category: Contains the unsupported character “:”. Model reply: dev:frontend",
    );
  });

  it("stops issuing fields when an import is cancelled", async () => {
    mocks.preferences.smallModelMode = true;
    const controller = new AbortController();
    mocks.run.mockImplementation(async () => {
      controller.abort();
      return "标题";
    });
    const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");

    await expect(bookmarkAnalysisService.analyzeBookmark({
      pageContent,
      signal: controller.signal,
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(mocks.run.mock.calls[0][2]).toBe(controller.signal);
  });
});
