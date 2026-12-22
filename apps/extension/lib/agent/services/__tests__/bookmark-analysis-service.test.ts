import { beforeEach, describe, expect, it, vi } from "vitest";
import { HarnessError } from "@pi-web-harness/protocol";
import type { PageContent } from "@/types";
import { analyzeBookmarkBatchTask, analyzeBookmarkFieldTask, analyzeBookmarkTask } from "../bookmark-analysis-tasks";

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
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

describe("batch task", () => {
  const items = [{ title: "Hooks", url: "https://react.dev/learn" }, { title: "Colors", url: "https://dribbble.com" }];
  const input = { language: "zh" as const, mode: "all" as const, items, categories: ["前端"], tags: [], scenario: "batch" as const };

  it("asks for plain text about several bookmarks and leaves asking again to the caller", async () => {
    const request = await analyzeBookmarkBatchTask.prepare({ ...input, temperature: 0.4, maxTokens: 900 }, { signal });
    expect(analyzeBookmarkBatchTask.outputSchema).toBeUndefined();
    expect(request).toMatchObject({ temperature: 0.4, maxTokens: 900, retries: 0 });
    expect(await request.parse?.("[2]\n摘要：配色。\n分类：设计\n标签：颜色")).toEqual([
      {}, { summary: "配色。", category: "设计", tags: ["颜色"] },
    ]);
  });

  it("asks once more about a single bookmark and says what was wrong", async () => {
    const request = await analyzeBookmarkBatchTask.prepare({ ...input, items: items.slice(0, 1) }, { signal });
    expect(request.retries).toBe(1);
    expect(() => request.parse?.("好的")).toThrow("没有按编号和字段输出结果");
    expect(request.retryPrompt?.("没有按编号和字段输出结果")).toContain("没有按编号和字段输出结果");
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

  it("keeps provider details when a field request fails", async () => {
    mocks.preferences.smallModelMode = true;
    mocks.run.mockRejectedValue(new HarnessError("TASK_FAILED", "404 Model qwen-test was not found"));
    const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");
    await expect(bookmarkAnalysisService.analyzeBookmark({ pageContent })).rejects.toThrow(
      "标题请求失败：404 Model qwen-test was not found",
    );
    expect(mocks.run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["zh", "分类校验失败：包含不支持的字符“。”. Model reply: 开发。", "包含不支持的字符“。”. Model reply: 开发。"],
    ["en", "Invalid category: Contains the unsupported character “:”. Model reply: dev:web", "Contains the unsupported character “:”. Model reply: dev:web"],
  ] as const)("reports in %s which field stayed invalid and what the model wrote", async (language, message, detail) => {
    mocks.preferences.language = language;
    mocks.preferences.smallModelMode = true;
    mocks.run.mockImplementation(async (_task, input) => {
      if (input.field === "category") throw invalid(detail);
      return "ok";
    });
    const { bookmarkAnalysisService } = await import("../bookmark-analysis-service");
    await expect(bookmarkAnalysisService.analyzeBookmark({ pageContent })).rejects.toThrow(message);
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
