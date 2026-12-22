import { beforeEach, describe, expect, it, vi } from "vitest";
import { HarnessError } from "@pi-web-harness/protocol";
import type { AIEndpoint, LocalCategory } from "@/types";
import type { BatchFields } from "../../bookmark-batch-output";
import type { AnalyzeBookmarkBatchTaskInput, AnalyzeBookmarkFieldTaskInput } from "../bookmark-analysis-tasks";
import type { LibraryAnalysisItem, LibraryAnalysisOptions, LibraryAnalysisOutcome } from "../library-analysis-service";

const CLOUD: AIEndpoint = { id: "openai", provider: "openai", baseUrl: "https://api.openai.com/v1" };
const LOCAL: AIEndpoint = { id: "ollama", provider: "ollama", baseUrl: "http://localhost:11434/v1" };

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  fetchPage: vi.fn(),
  isPrivate: vi.fn(),
  storage: { getCategories: vi.fn(), getBookmarks: vi.fn(), getContentsMap: vi.fn(), createCategory: vi.fn() },
  preferences: { language: "zh", temperature: 0.2, presetTags: [] as string[], smallModelMode: false, endpoint: {} as AIEndpoint },
}));
vi.mock("../../harness/run-task", () => ({ runAgentTask: mocks.run }));
vi.mock("../../ai-preferences", () => ({ readAIPreferences: vi.fn(async () => mocks.preferences) }));
vi.mock("../../fetch-page-content", () => ({ fetchPageContentForAI: mocks.fetchPage }));
vi.mock("@/lib/privacy/privacy-detector", () => ({ containsPrivateContent: mocks.isPrivate }));
vi.mock("@/lib/storage/bookmark-storage", () => ({ bookmarkStorage: mocks.storage }));

const { libraryAnalysisService } = await import("../library-analysis-service");

const category = (name: string): LocalCategory => ({ id: `id-${name}`, name, parentId: null, order: 0, createdAt: 1 });
const CATEGORIES = Array.from({ length: 12 }, (_, n) => category(`分类${n}`));
const items = (count: number): LibraryAnalysisItem[] =>
  Array.from({ length: count }, (_, n) => ({ id: `b${n}`, url: `https://site-${n}.test/`, title: `书签${n}` }));
const fieldsFor = (title: string): BatchFields => ({ summary: `${title}的摘要`, category: "分类1", tags: ["标签"] });
const invalid = () => new HarnessError("INVALID_TASK_OUTPUT", "Task returned an invalid result: 没有按编号和字段输出结果");

type BatchCall = [task: { name: string }, input: AnalyzeBookmarkBatchTaskInput, signal: AbortSignal];
const batchInputs = () => (mocks.run.mock.calls as BatchCall[]).map(([, input]) => input);
const batchTitles = () => batchInputs().map((input) => input.items.map((item) => item.title));

async function analyze(options: Partial<LibraryAnalysisOptions> & Pick<LibraryAnalysisOptions, "items">) {
  const steps: LibraryAnalysisOutcome[][] = [];
  for await (const outcomes of libraryAnalysisService.analyze(options)) steps.push(outcomes);
  return { steps, outcomes: steps.flat() };
}

beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(mocks.preferences, { language: "zh", presetTags: [], smallModelMode: false, endpoint: CLOUD });
  mocks.isPrivate.mockResolvedValue({ isPrivate: false });
  mocks.storage.getCategories.mockResolvedValue(CATEGORIES);
  mocks.storage.getBookmarks.mockResolvedValue([]);
  mocks.storage.getContentsMap.mockResolvedValue({});
  mocks.storage.createCategory.mockImplementation(async (name: string) => category(name));
  mocks.fetchPage.mockImplementation(async (url: string) => `${url} 的正文`);
  mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkBatchTaskInput) => input.items.map(({ title }) => fieldsFor(title)));
});

describe("asking a cloud model", () => {
  it("puts several bookmarks into a request and reports them in order", async () => {
    // The first request is the slowest.
    mocks.run.mockImplementationOnce(async (_task: unknown, input: AnalyzeBookmarkBatchTaskInput) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return input.items.map(({ title }) => fieldsFor(title));
    });
    const { outcomes, steps } = await analyze({ items: items(30) });

    expect(batchTitles().map((titles) => titles.length)).toEqual([4, 4, 4, 4, 4, 4, 4, 2]);
    expect(steps.map((step) => step.length)).toEqual([4, 4, 4, 4, 4, 4, 4, 2]);
    expect(outcomes.map(({ id }) => id)).toEqual(items(30).map(({ id }) => id));
    expect(outcomes[5]).toEqual({
      id: "b5",
      result: { description: "书签5的摘要", categoryId: "id-分类1", tags: ["标签"], newCategories: [] },
    });
    expect(batchInputs()[0]).toMatchObject({ scenario: "batch", language: "zh", temperature: 0.2, mode: "all" });
    expect(mocks.fetchPage).not.toHaveBeenCalled();
  });

  it("asks again only about the bookmarks an answer left open, and fills the gaps", async () => {
    mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkBatchTaskInput) =>
      input.items.map(({ title }) => {
        if (input.items.length === 1) return { summary: "第二次的摘要", tags: ["补上"] };
        return title === "书签2" ? { summary: "第一次的摘要", category: "分类2" } : fieldsFor(title);
      }),
    );
    const { outcomes } = await analyze({ items: items(24) });

    expect(batchTitles().filter((titles) => titles.length === 1)).toEqual([["书签2"]]);
    expect(outcomes[2].result).toEqual({ description: "第二次的摘要", categoryId: "id-分类2", tags: ["补上"], newCategories: [] });
  });

  it("does not let one bookmark the provider refuses spoil its batch", async () => {
    mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkBatchTaskInput) => {
      if (input.items.some(({ title }) => title === "书签1")) throw new HarnessError("TASK_FAILED", "400 Content is not allowed");
      return input.items.map(({ title }) => fieldsFor(title));
    });
    const { outcomes } = await analyze({ items: items(24) });
    expect(outcomes.filter(({ error }) => error).map(({ id, error }) => [id, error?.message])).toEqual([["b1", "400 Content is not allowed"]]);
  });

  it("makes smaller batches for a model that cannot cope with several bookmarks", async () => {
    mocks.preferences.endpoint = LOCAL;
    mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkBatchTaskInput) => {
      if (input.items.length > 1) throw invalid();
      return [fieldsFor(input.items[0].title)];
    });
    const { outcomes } = await analyze({ items: items(100) });
    expect(outcomes.every(({ result }) => result)).toBe(true);
    // Only the batches that were on their way when the first one failed were asked twice.
    expect(batchTitles().filter((titles) => titles.length > 1).length).toBeLessThanOrEqual(21);
    expect(batchTitles().at(-1)).toHaveLength(1);
  });

  it("stops asking when the key is wrong, and still reports every bookmark", async () => {
    mocks.run.mockRejectedValue(new HarnessError("TASK_FAILED", "401 Incorrect API key provided"));
    const { outcomes } = await analyze({ items: items(200) });
    expect(outcomes).toHaveLength(200);
    expect(outcomes.every(({ error }) => error?.message.includes("401"))).toBe(true);
    expect(mocks.run.mock.calls.length).toBeLessThanOrEqual(6);
  });
});

describe("categories and tags", () => {
  it("creates a new category once and offers it to later requests", async () => {
    mocks.storage.getCategories.mockResolvedValue([]);
    mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkBatchTaskInput) =>
      input.items.map(({ title }) => ({ ...fieldsFor(title), category: "人工智能" })),
    );
    const { outcomes } = await analyze({ items: items(12) });

    expect(mocks.storage.createCategory).toHaveBeenCalledTimes(1);
    expect(outcomes.map(({ result }) => result?.categoryId)).toEqual(Array(12).fill("id-人工智能"));
    expect(outcomes.flatMap(({ result }) => result?.newCategories ?? [])).toHaveLength(1);
    // The first request goes out alone, so that all others know what it came up with.
    expect(batchInputs().map((input) => input.categories)).toEqual([[], ...Array(5).fill(["人工智能"])]);
  });

  it.each([
    ["category", { description: "", categoryId: "id-分类1", tags: [] }],
    ["tags", { description: "", categoryId: null, tags: ["标签"] }],
  ] as const)("asks for and applies only what mode %s changes", async (mode, result) => {
    mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkBatchTaskInput) =>
      input.items.map((): BatchFields => (mode === "category" ? { category: "分类1" } : { tags: ["标签"] })),
    );
    const { outcomes } = await analyze({ items: items(3), mode });
    expect(outcomes[0].result).toMatchObject(result);
    const [input] = batchInputs();
    expect(input.mode).toBe(mode);
    expect(input.categories.length > 0).toBe(mode === "category");
  });
});

describe("what a model gets to read", () => {
  it("reads pages from the web when asked to, and makes do with the title when that fails", async () => {
    mocks.fetchPage.mockImplementation(async (url: string) => {
      if (url.includes("site-1")) throw new Error("页面抓取失败 (404)");
      return "正文";
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { outcomes } = await analyze({ items: items(2), fetchPages: true });
    expect(batchInputs().flatMap((input) => input.items.map(({ text }) => text))).toEqual(["正文", ""]);
    expect(outcomes.every(({ result }) => result)).toBe(true);
  });

  it("prefers the copy saved with a bookmark", async () => {
    mocks.storage.getContentsMap.mockResolvedValue({ b0: "# 已保存\n\n[正文](https://x.test)", other: "别的书签" });
    await analyze({ items: items(2), fetchPages: true, inLibrary: true });
    expect(batchInputs().flatMap((input) => input.items.map(({ text }) => text))).toEqual(["已保存 正文", "https://site-1.test/ 的正文"]);
    expect(mocks.fetchPage).toHaveBeenCalledTimes(1);
  });

  it("never sends the text of a private page, saved or not", async () => {
    mocks.isPrivate.mockResolvedValue({ isPrivate: true });
    mocks.storage.getContentsMap.mockResolvedValue({ b0: "私密内容" });
    await analyze({ items: items(2), fetchPages: true, inLibrary: true });
    expect(JSON.stringify(mocks.run.mock.calls)).not.toContain("私密内容");
    expect(mocks.fetchPage).not.toHaveBeenCalled();
  });

  it("does not load a page for its category or tags when the bookmark has a description", async () => {
    const described = items(2).map((item, n) => (n === 0 ? { ...item, description: "这是一段足够长的说明，已经讲清楚了这个网页的主题和它的主要内容。" } : item));
    await analyze({ items: described, mode: "tags", fetchPages: true });
    expect(mocks.fetchPage.mock.calls.map(([url]) => url)).toEqual(["https://site-1.test/"]);
  });
});

describe("asking a small model", () => {
  const fieldInputs = () => (mocks.run.mock.calls as Array<[unknown, AnalyzeBookmarkFieldTaskInput]>).map(([, input]) => input);
  const answers = { title: "", summary: "摘要", category: "分类1", tags: ["标签"] };

  beforeEach(() => {
    Object.assign(mocks.preferences, { smallModelMode: true, endpoint: LOCAL });
    mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkFieldTaskInput) => answers[input.field]);
  });

  it("asks one short question at a time and never for the title", async () => {
    let running = 0;
    mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkFieldTaskInput) => {
      expect(++running).toBe(1);
      await Promise.resolve();
      running--;
      return answers[input.field];
    });
    const { outcomes } = await analyze({ items: items(2), fetchPages: true });
    expect(fieldInputs().map(({ field, smallModelMode, scenario }) => [field, smallModelMode, scenario])).toEqual(
      ["summary", "category", "tags", "summary", "category", "tags"].map((field) => [field, true, "batch"]),
    );
    expect(outcomes[1].result).toEqual({ description: "摘要", categoryId: "id-分类1", tags: ["标签"], newCategories: [] });
  });

  it("does not have it make up a summary from a title", async () => {
    const { outcomes } = await analyze({ items: items(1) });
    expect(fieldInputs().map(({ field }) => field)).toEqual(["category", "tags"]);
    expect(outcomes[0].result?.description).toBe("");
  });

  it("keeps the other fields when one answer stays unusable", async () => {
    mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkFieldTaskInput) => {
      if (input.field === "category") throw invalid();
      return answers[input.field];
    });
    const { outcomes } = await analyze({ items: items(1), fetchPages: true });
    expect(outcomes[0].result).toMatchObject({ description: "摘要", categoryId: null, tags: ["标签"] });
    expect(mocks.storage.createCategory).not.toHaveBeenCalled();
  });

  it("goes on with the open fields after a pause when the server is busy", async () => {
    vi.useFakeTimers();
    try {
      let refused = false;
      mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkFieldTaskInput) => {
        if (input.field === "category" && !refused) {
          refused = true;
          throw new HarnessError("TASK_FAILED", "503 server busy");
        }
        return answers[input.field];
      });
      const pending = analyze({ items: items(1), fetchPages: true });
      await vi.advanceTimersByTimeAsync(5_000);
      const { outcomes } = await pending;
      expect(outcomes[0].result).toMatchObject({ description: "摘要", tags: ["标签"] });
      expect(fieldInputs().map(({ field }) => field)).toEqual(["summary", "category", "category", "tags"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("cancelling", () => {
  it("aborts the open requests and starts no others", async () => {
    const controller = new AbortController();
    const signals: AbortSignal[] = [];
    mocks.run.mockImplementation((_task: unknown, _input: unknown, signal: AbortSignal) => {
      signals.push(signal);
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    });
    const pending = expect(analyze({ items: items(100), signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(signals).toHaveLength(6));
    controller.abort();
    await pending;
    expect(signals.every(({ aborted }) => aborted)).toBe(true);
    expect(signals).toHaveLength(6);
    expect(mocks.storage.createCategory).not.toHaveBeenCalled();
  });

  it("aborts the open requests when the caller stops listening", async () => {
    const signals: AbortSignal[] = [];
    mocks.run.mockImplementation(async (_task: unknown, input: AnalyzeBookmarkBatchTaskInput, signal: AbortSignal) => {
      signals.push(signal);
      return input.items.map(({ title }) => fieldsFor(title));
    });
    for await (const outcomes of libraryAnalysisService.analyze({ items: items(100) })) {
      expect(outcomes).toHaveLength(4);
      break;
    }
    expect(signals[0].aborted).toBe(true);
  });

  it("gives up on a request that takes too long and names the time", async () => {
    vi.useFakeTimers();
    const realTimeout = AbortSignal.timeout;
    // The real one does not follow the fake clock.
    AbortSignal.timeout = (ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("timed out", "TimeoutError")), ms);
      return controller.signal;
    };
    try {
      mocks.run.mockImplementation((_task: unknown, _input: unknown, signal: AbortSignal) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })));
      const pending = analyze({ items: items(1) });
      await vi.advanceTimersByTimeAsync(120_000);
      const { outcomes } = await pending;
      expect(outcomes[0].error?.message).toBe("模型在 120 秒内没有答完");
      expect(mocks.run).toHaveBeenCalledTimes(1);
    } finally {
      AbortSignal.timeout = realTimeout;
      vi.useRealTimers();
    }
  });
});
