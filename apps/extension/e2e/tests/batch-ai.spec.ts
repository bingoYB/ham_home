import type { BrowserContext, Page, Worker } from "@playwright/test";
import { test, expect } from "../fixtures";
import type { E2EVariant } from "../helpers/variants";
import { createBookmarkFixture, createCategoryFixture } from "../helpers/factories";
import { pointAiConfigToMock, promptOf, startMockAiServer, type MockAiServer } from "../helpers/mock-ai-server";
import { openAppPage, setHiddenFileInput } from "../helpers/pages";
import { getBookmarks, resetExtensionData, seedBookmarks, seedCategories } from "../helpers/storage";

/**
 * The mock runs on this computer, so the extension treats it as a local model:
 * two bookmarks per request, two requests at once.
 */
const COUNT = 6;
const REQUESTS = COUNT / 2;

/** What a model answers to a batch prompt: every bookmark with the fields it was asked for. */
function answerBatch(prompt: string): string {
  const titles = [...prompt.matchAll(/^(?:标题|Title): (.+)$/gm)].map(([, title]) => title);
  const answer = (title: string) => `摘要: ${title} 的新摘要\n分类: 工具\n标签: 效率, 书签`;
  return titles.length === 1 ? answer(titles[0]) : titles.map((title, index) => `[${index + 1}]\n${answer(title)}`).join("\n");
}

interface BatchSetup {
  context: BrowserContext;
  extensionId: string;
  extensionWorker: Worker;
  e2eVariant: E2EVariant;
  server: MockAiServer;
}

async function setUp({ extensionWorker, e2eVariant, server }: BatchSetup): Promise<void> {
  await resetExtensionData(extensionWorker, { settings: e2eVariant.settings });
  await pointAiConfigToMock(extensionWorker, server.baseUrl);
  await seedCategories(extensionWorker, [
    createCategoryFixture({ id: "cat-tools", name: "工具" }),
    // With only a few categories, the first requests would go out one by one.
    ...Array.from({ length: 10 }, (_, n) => createCategoryFixture({ id: `cat-${n}`, name: `分类 ${n}` })),
  ]);
}

async function startOrganizing(setup: BatchSetup, count = COUNT): Promise<Page> {
  await setUp(setup);
  const pages = setup.server.baseUrl.replace(/\/v1$/, "/fixture");
  await seedBookmarks(setup.extensionWorker, Array.from({ length: count }, (_, n) =>
    createBookmarkFixture({
      id: `b${n}`, url: `${pages}/${n}`, title: `Page ${n}`, description: "",
      // The first one was saved with its page. The others have to be read from the web.
      content: n === 0 ? "# Saved copy\n\nKept with the [bookmark](https://e2e.test)." : "",
    })));
  const page = await openAppPage(setup.context, setup.extensionId, "all");
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: /全选|Select All/ }).click();
  await page.getByRole("button", { name: /^(批量 AI 整理|Batch AI Organize)$/ }).click();
  return page;
}

async function startImport(setup: BatchSetup): Promise<Page> {
  await setUp(setup);
  const page = await openAppPage(setup.context, setup.extensionId, "import-export");
  await page.locator("#enable-ai-analysis").click();
  const links = Array.from({ length: COUNT }, (_, n) => `<DT><A HREF="https://import-${n}.e2e.test/">Page ${n}</A>`);
  await setHiddenFileInput(page, 'input[type="file"]', {
    name: "bookmarks.html", mimeType: "text/html", buffer: Buffer.from(`<DL><p>${links.join("")}</DL>`),
  });
  return page;
}

const goTo = (page: Page, view: string) => page.evaluate((hash) => { window.location.hash = hash; }, view);
const countOrganized = async (worker: Worker) =>
  (await getBookmarks(worker)).filter(({ description }) => description?.endsWith("的新摘要")).length;
const organizeProgress = (page: Page) => page.getByText(new RegExp(`/${COUNT}\\)`));
const importProgress = (page: Page) => page.getByText(new RegExp(`\\d+ ?/ ?${COUNT}`)).first();

test.describe("BATCH-AI 批量导入与批量整理", () => {
  let setup: BatchSetup;
  let server: MockAiServer;
  test.beforeEach(async ({ context, extensionId, extensionWorker, e2eVariant }) => {
    server = await startMockAiServer();
    setup = { context, extensionId, extensionWorker, e2eVariant, server };
  });
  test.afterEach(async () => { await server.close(); });

  test("BATCH-AI-001 一次请求整理多个书签，依据正文而不是菜单", async () => {
    server.answerWith((prompt) => ({ chunks: [answerBatch(prompt)] }));
    await startOrganizing(setup);
    await expect.poll(() => countOrganized(setup.extensionWorker)).toBe(COUNT);

    expect(server.requests).toHaveLength(REQUESTS);
    const prompts = server.requests.map(promptOf).join("\n");
    expect(prompts).toContain("Saved copy Kept with the bookmark.");
    expect(prompts.match(/A page about bookmark management\./g)).toHaveLength(COUNT - 1);
    expect(prompts).not.toMatch(/Fixture (navigation|footer)/);
    for (const bookmark of await getBookmarks(setup.extensionWorker)) {
      expect(bookmark).toMatchObject({ categoryId: "cat-tools", tags: ["效率", "书签"], title: expect.stringMatching(/^Page \d$/) });
    }
  });

  test("BATCH-AI-002 离开列表再回来、另开标签页，都不会重复整理", async () => {
    server.answerWith((prompt) => ({ chunks: [answerBatch(prompt)], responseDelayMs: 2_000 }));
    const page = await startOrganizing(setup);
    await expect.poll(() => server.requests.length).toBe(2);

    await goTo(page, "settings");
    await expect(organizeProgress(page)).toBeHidden();
    await goTo(page, "all");
    await expect(organizeProgress(page)).toBeVisible();
    const other = await openAppPage(setup.context, setup.extensionId, "all");
    await expect(organizeProgress(other)).toBeVisible();

    await expect.poll(() => countOrganized(setup.extensionWorker)).toBe(COUNT);
    await expect(organizeProgress(page)).toBeHidden();
    await expect(organizeProgress(other)).toBeHidden();
    expect(server.requests).toHaveLength(REQUESTS);
  });

  test("BATCH-AI-003 整理中的标签页关闭后，由另一个标签页接着做完", async () => {
    server.answerWith((prompt) => ({ chunks: [answerBatch(prompt)], responseDelayMs: 1_500 }));
    const page = await startOrganizing(setup);
    const other = await openAppPage(setup.context, setup.extensionId, "all");
    await expect.poll(() => countOrganized(setup.extensionWorker)).toBeGreaterThan(0);
    await page.close();

    await expect.poll(() => countOrganized(setup.extensionWorker)).toBe(COUNT);
    await expect(organizeProgress(other)).toBeHidden();
    // What was saved is not asked about again.
    expect(server.requests.length).toBeLessThan(REQUESTS * 2);
  });

  test("BATCH-AI-004 导入中离开再回来，进度与结果照常显示且不重复分析", async () => {
    server.answerWith((prompt) => ({ chunks: [answerBatch(prompt)], responseDelayMs: 2_000 }));
    const page = await startImport(setup);
    await expect.poll(() => server.requests.length).toBe(2);

    await goTo(page, "all");
    await expect(page.getByPlaceholder(/搜索书签|Search bookmarks/)).toBeVisible();
    await goTo(page, "import-export");
    await expect(importProgress(page)).toBeVisible();

    await expect(page.getByTestId("import-result")).toBeVisible();
    await expect(page.getByTestId("import-result")).toContainText(/导入完成|Import completed/i);
    expect(await countOrganized(setup.extensionWorker)).toBe(COUNT);
    expect(server.requests).toHaveLength(REQUESTS);
  });

  test("BATCH-AI-005 回到导入页后仍可停止原来的导入", async () => {
    server.answerWith((prompt) => ({ chunks: [answerBatch(prompt)], responseDelayMs: 20_000 }));
    const page = await startImport(setup);
    await expect.poll(() => server.requests.length).toBe(2);
    await goTo(page, "all");
    await expect(page.getByPlaceholder(/搜索书签|Search bookmarks/)).toBeVisible();
    await goTo(page, "import-export");

    await page.getByRole("button", { name: /停止导入|Stop Import/i }).click();
    await expect(page.getByText(/导入已停止|Import stopped/i).first()).toBeVisible();
    await expect.poll(() => server.requests.map(({ aborted }) => aborted)).toEqual([true, true]);
    expect(await getBookmarks(setup.extensionWorker)).toHaveLength(0);
  });

  test("BATCH-AI-006 被限流时先暂停，再接着整理完", async () => {
    // Enough refusals for both requests that go out at once, with the retries of their client.
    server.answerWith((prompt, index) => index < 6
      ? { chunks: [], error: { status: 429, message: "Rate limit reached for requests per min" } }
      : { chunks: [answerBatch(prompt)] });
    const page = await startOrganizing(setup);
    await expect.poll(() => countOrganized(setup.extensionWorker), { timeout: 30_000 }).toBe(COUNT);
    await expect(organizeProgress(page)).toBeHidden();
    await expect(page.getByText(/Rate limit reached/)).toBeHidden();
  });

  test("BATCH-AI-007 密钥无效时立即停止，并说明原因", async () => {
    server.answerWith(() => ({ chunks: [], error: { status: 401, message: "Incorrect API key provided" } }));
    const page = await startOrganizing(setup, 30);
    await expect(page.getByText(/Incorrect API key provided/).first()).toBeVisible();
    expect(server.requests.length).toBeLessThanOrEqual(2);
    expect(await countOrganized(setup.extensionWorker)).toBe(0);
  });
});
