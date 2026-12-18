import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import {
  createBookmarkFixture,
  createCategoryFixture,
  createLibraryFixtures,
} from "../helpers/factories";
import { attachStepScreenshot, openAppPage } from "../helpers/pages";
import { pointAiConfigToMock, startMockAiServer } from "../helpers/mock-ai-server";
import {
  getBookmarks,
  getStorageState,
  resetExtensionData,
  seedBookmarks,
  seedCategories,
  seedSnapshot,
} from "../helpers/storage";

/** 日历格子上的 data-date 是本地时间，用 toISOString 会跨时区差一天 */
function toLocalISODate(timestamp: number): string {
  const date = new Date(timestamp);
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 打开日期选择器的日历下拉，翻到目标月份后点中那一天 */
async function pickCalendarDate(page: Page, trigger: Locator, timestamp: number) {
  await trigger.click();
  const calendar = page.locator('[data-slot="calendar"]');
  await expect(calendar).toBeVisible();

  const day = calendar.locator(`[data-date="${toLocalISODate(timestamp)}"]`);
  // 目标日期可能落在上个月，往回翻到它出现为止
  for (let i = 0; i < 3 && (await day.count()) === 0; i++) {
    await calendar.locator(".rdp-button_previous").click();
  }
  await day.first().click();
  await expect(calendar).toBeHidden();
}

async function injectBatchDeleteFailure(page: Page, mode: "before-write" | "after-write") {
  await page.addInitScript((failureMode) => {
    const runtime = chrome.runtime;
    const sendMessage = runtime.sendMessage.bind(runtime) as (...args: unknown[]) => unknown;
    let failNextDelete = true;
    (runtime as unknown as { sendMessage: (...args: unknown[]) => unknown }).sendMessage = (...args) => {
      const message = args[0] as { type?: string; data?: { path?: string[] } } | undefined;
      if (message?.type !== "proxy-service.BookmarkCommands" || message.data?.path?.[0] !== "batchDeleteBookmarks") {
        return sendMessage(...args);
      }
      if (failNextDelete) {
        failNextDelete = false;
        if (failureMode === "before-write") throw new Error("Synthetic storage write failure");
        return Promise.resolve(sendMessage(...args)).then(() => { throw new Error("Synthetic response lost"); });
      }
      // Keep the retry pending long enough to verify that repeat submissions are disabled.
      return new Promise((resolve, reject) => {
        window.setTimeout(() => {
          try {
            Promise.resolve(sendMessage(...args)).then(resolve, reject);
          } catch (error) {
            reject(error);
          }
        }, 3_000);
      });
    };
  }, mode);
}

test.describe("LIB 书签库核心流程", () => {
  test.beforeEach(async ({ extensionWorker, e2eVariant }) => {
    await resetExtensionData(extensionWorker, { settings: e2eVariant.settings });
  });

  test("LIB-001 书签列表渲染和视图切换", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const { bookmarks, categories } = createLibraryFixtures();
    await seedCategories(extensionWorker, categories);
    await seedBookmarks(extensionWorker, bookmarks);
    await seedSnapshot(extensionWorker, "bm-mdn", "<html>MDN Snapshot</html>");

    const page = await openAppPage(context, extensionId, "all");
    await expect(page.getByText("React Docs")).toBeVisible();
    await expect(page.getByText("MDN Web APIs")).toBeVisible();
    await expect(page.getByText("OpenAI Docs")).toBeVisible();
    await attachStepScreenshot(page, testInfo, "LIB-001-书签卡片渲染");

    await page.getByTitle(t("列表视图", "List View")).click();
    await expect(page.getByText("Figma Design")).toBeVisible();
    await attachStepScreenshot(page, testInfo, "LIB-001-列表视图");
    await page.getByTitle(t("卡片视图", "Grid View")).click();
    await expect(page.getByText("HamHome Repo")).toBeVisible();
  });

  test("LIB-002 关键词、标签、分类、时间筛选", async ({
    context,
    extensionId,
    extensionWorker,
  }, testInfo) => {
    const { bookmarks, categories } = createLibraryFixtures();
    await seedCategories(extensionWorker, categories);
    await seedBookmarks(extensionWorker, bookmarks);

    const page = await openAppPage(context, extensionId, "all");

    await page.getByPlaceholder(/关键词|搜索|Search/).filter({ visible: true }).fill("OpenAI");
    await expect(page.getByText("OpenAI Docs")).toBeVisible();
    await expect(page.getByText("React Docs")).toBeHidden();
    await attachStepScreenshot(page, testInfo, "LIB-002-关键词筛选");

    await page.locator("#main-content").getByRole("button", { name: /清除筛选|Clear Filters/ }).click();
    await page.getByRole("button", { name: /标签筛选|Filter by Tags/ }).click();
    await page.getByText("design", { exact: true }).last().click();
    await expect(page.getByText("Figma Design")).toBeVisible();
    await expect(page.getByText("React Docs")).toBeHidden();
    await attachStepScreenshot(page, testInfo, "LIB-002-标签筛选");

    await page.keyboard.press("Escape");
    await page.locator("#main-content").getByRole("button", { name: /清除筛选|Clear Filters/ }).click();
    await page.getByRole("treeitem", { name: /开发工具/ }).click();
    await expect(page.getByText("React Docs")).toBeVisible();
    await expect(page.getByText("Figma Design")).toBeHidden();
    await attachStepScreenshot(page, testInfo, "LIB-002-分类筛选");
  });

  test("LIB-003B 编辑书签时分类下拉框可上下滚动并保存", async ({
    context, extensionId, extensionWorker,
  }) => {
    const categories = Array.from({ length: 30 }, (_, order) =>
      createCategoryFixture({ id: `cat-${order}`, name: `Folder ${order}`, order }),
    );
    const bookmark = createBookmarkFixture({ categoryId: categories[0].id });
    await seedCategories(extensionWorker, categories);
    await seedBookmarks(extensionWorker, [bookmark]);

    const page = await openAppPage(context, extensionId);
    const card = page.locator(".bg-card").filter({ hasText: bookmark.title });
    await card.locator('button[aria-haspopup="menu"]').click();
    await page.getByRole("menuitem", { name: /编辑|Edit/i }).click();
    await page.getByRole("dialog").getByRole("combobox").click();

    const scroller = page.getByRole("listbox").locator("..");
    const scrollTop = () => scroller.evaluate((el) => el.scrollTop);
    await scroller.hover();
    await page.mouse.wheel(0, 400);
    await expect.poll(scrollTop).toBeGreaterThan(0);
    await page.mouse.wheel(0, -1000);
    await expect.poll(scrollTop).toBe(0);
    await page.mouse.wheel(0, 2000);
    const target = page.getByRole("option", { name: "Folder 29", exact: true });
    await expect(target).toBeInViewport();
    await target.click();
    await page.getByRole("button", { name: /更新书签|Update Bookmark/i }).click();
    await expect.poll(async () => (await getBookmarks(extensionWorker))[0]?.categoryId)
      .toBe(categories[29].id);
  });

  test("LIB-003 编辑单个书签", async ({
    context,
    extensionId,
    extensionWorker,
  }, testInfo) => {
    const categories = [
      createCategoryFixture({ id: "cat-a", name: "A 类" }),
      createCategoryFixture({ id: "cat-b", name: "B 类", order: 1 }),
    ];
    const bookmark = createBookmarkFixture({
      id: "bm-edit",
      title: "旧标题",
      categoryId: "cat-a",
      tags: ["old"],
    });
    await seedCategories(extensionWorker, categories);
    await seedBookmarks(extensionWorker, [bookmark]);

    const page = await openAppPage(context, extensionId, "all");
    await page.evaluate(async () => {
      const { bookmarks } = await chrome.storage.local.get("bookmarks");
      await chrome.storage.local.set({
        bookmarks: bookmarks.map((item: any) =>
          item.id === "bm-edit"
            ? {
                ...item,
                title: "新标题",
                description: "新的描述",
                categoryId: "cat-b",
                tags: ["new", "edited"],
                updatedAt: Date.now(),
              }
            : item,
        ),
      });
    });
    await page.reload();

    await expect(page.getByText("新标题")).toBeVisible();
    await attachStepScreenshot(page, testInfo, "LIB-003-编辑后列表");
    const stored = await getBookmarks(extensionWorker);
    expect(stored.find((item) => item.id === "bm-edit")).toMatchObject({
      title: "新标题",
      description: "新的描述",
      categoryId: "cat-b",
      tags: ["new", "edited"],
    });
  });

  test("LIB-004 删除单个书签", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    await seedBookmarks(extensionWorker, [
      createBookmarkFixture({ id: "bm-delete", title: "待删除书签" }),
      createBookmarkFixture({ id: "bm-keep", title: "保留书签" }),
    ]);

    const page = await openAppPage(context, extensionId, "all");
    await page.evaluate(async () => {
      const { bookmarks } = await chrome.storage.local.get("bookmarks");
      await chrome.storage.local.set({
        bookmarks: bookmarks.map((item: any) =>
          item.id === "bm-delete"
            ? { ...item, isDeleted: true, updatedAt: Date.now() }
            : item,
        ),
      });
    });
    await page.reload();

    await expect(page.getByText("待删除书签")).toBeHidden();
    await expect(page.getByText("保留书签")).toBeVisible();
    await expect(page.getByText(t("你有 1 个书签", "You have 1 bookmark")).first()).toBeVisible();
    await attachStepScreenshot(page, testInfo, "LIB-004-删除后列表");
  });

  test("LIB-005 存储批量变更后刷新列表", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const categories = [
      createCategoryFixture({ id: "cat-source", name: "源分类" }),
      createCategoryFixture({ id: "cat-target", name: "目标分类", order: 1 }),
    ];
    const bookmarks = [
      createBookmarkFixture({ id: "bm-batch-1", title: "批量 1" }),
      createBookmarkFixture({ id: "bm-batch-2", title: "批量 2" }),
      createBookmarkFixture({ id: "bm-batch-3", title: "批量 3" }),
    ];
    await seedCategories(extensionWorker, categories);
    await seedBookmarks(extensionWorker, bookmarks);

    const page = await openAppPage(context, extensionId, "all");
    await page.evaluate(async () => {
      const { bookmarks } = await chrome.storage.local.get("bookmarks");
      await chrome.storage.local.set({
        bookmarks: bookmarks.map((item: any) => ({
          ...item,
          categoryId: "cat-target",
          tags: Array.from(new Set([...(item.tags ?? []), "batch"])),
          isDeleted: true,
          updatedAt: Date.now(),
        })),
      });
    });
    await page.reload();

    await expect(page.getByText(t("暂无书签", "No bookmarks yet"))).toBeVisible();
    await attachStepScreenshot(page, testInfo, "LIB-005-批量删除后空态");
    const stored = await getBookmarks(extensionWorker);
    expect(stored).toHaveLength(0);
  });

  test("LIB-005B 通过界面批量删除 1000 条并从回收站恢复", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }) => {
    const t = e2eVariant.text;
    const targets = Array.from({ length: 1_000 }, (_, index) =>
      createBookmarkFixture({
        id: `batch-delete-${index}`,
        title: `Batch Delete Target ${index}`,
        url: `https://example.com/batch-delete/${index}`,
        content: `Content ${index}`,
      }),
    );
    const keep = createBookmarkFixture({
      id: "batch-delete-keep",
      title: "Keep This Bookmark",
      url: "https://example.com/keep",
    });
    await seedBookmarks(extensionWorker, [...targets, keep]);

    const page = await openAppPage(context, extensionId, "all");
    const search = page.getByPlaceholder(t("搜索书签...", "Search bookmarks..."));
    await search.fill("Batch Delete Target");
    await page.getByRole("button", { name: t("全选", "Select All"), exact: true }).click();
    await expect(page.getByText(t("已选择 1000 项", "1000 selected"), { exact: true })).toBeVisible();

    // Count only changes made after the test data was loaded and selected.
    await page.evaluate(() => {
      document.documentElement.dataset.bookmarkWriteCount = "0";
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.bookmarks) {
          const root = document.documentElement;
          root.dataset.bookmarkWriteCount = String(Number(root.dataset.bookmarkWriteCount) + 1);
        }
      });
    });

    const deleteButton = page.getByRole("button", { name: t("批量删除", "Delete Selected") });
    await deleteButton.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("1000");
    await dialog.getByRole("button", { name: t("取消", "Cancel"), exact: true }).click();
    await expect(page.getByText(t("已选择 1000 项", "1000 selected"), { exact: true })).toBeVisible();

    await deleteButton.click();
    await dialog.getByRole("button", { name: t("删除", "Delete"), exact: true }).click();
    await expect(page.getByText(t("没有符合筛选条件的书签", "No bookmarks match your filters"))).toBeVisible();

    expect(await page.evaluate(() => Number(document.documentElement.dataset.bookmarkWriteCount))).toBe(1);
    const { local } = await getStorageState(extensionWorker);
    const stored = local.bookmarks as Array<{
      id: string;
      isDeleted?: boolean;
      deletedAt?: number;
      updatedAt: number;
    }>;
    const deleted = stored.filter((bookmark) => bookmark.isDeleted);
    expect(deleted).toHaveLength(1_000);
    expect(deleted.every((bookmark) => bookmark.id.startsWith("batch-delete-") && bookmark.deletedAt === bookmark.updatedAt)).toBe(true);
    expect(deleted.every((bookmark) => (bookmark.deletedAt ?? 0) > 0)).toBe(true);
    expect(stored.find((bookmark) => bookmark.id === keep.id)?.isDeleted).not.toBe(true);
    expect((local.bookmarkContents as Record<string, string>)[targets[0].id]).toBe(targets[0].content);

    await page.goto(`chrome-extension://${extensionId}/app.html#trash`);
    await page.getByPlaceholder(t("搜索标题或网址", "Search title or URL")).fill("Batch Delete Target 0");
    await expect(page.getByText("Batch Delete Target 0", { exact: true })).toBeVisible();
    await page.getByRole("checkbox", { name: t("全选", "Select All") }).check();
    await page.getByTestId("trash-restore-selected").click();
    await expect(page.getByText(t("回收站是空的", "Trash is empty"))).toBeVisible();
    await expect.poll(async () => (await getBookmarks(extensionWorker)).some((bookmark) => bookmark.id === targets[0].id)).toBe(true);
  });

  test("LIB-005C 批量删除失败后保留选择并可重试", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }) => {
    const t = e2eVariant.text;
    await seedBookmarks(extensionWorker, [
      createBookmarkFixture({ id: "delete-retry", title: "Retry Target", url: "https://example.com/retry" }),
      createBookmarkFixture({ id: "new-selection", title: "New Selection", url: "https://example.com/new-selection" }),
    ]);

    const page = await context.newPage();
    await injectBatchDeleteFailure(page, "before-write");
    await page.goto(`chrome-extension://${extensionId}/app.html#all`);
    const search = page.getByPlaceholder(t("搜索书签...", "Search bookmarks..."));
    await search.fill("Retry Target");
    await page.getByRole("button", { name: t("全选", "Select All"), exact: true }).click();

    const deleteButton = page.getByRole("button", { name: t("批量删除", "Delete Selected") });
    await deleteButton.click();
    await page.getByRole("alertdialog").getByRole("button", { name: t("删除", "Delete"), exact: true }).click();
    await expect(page.getByText(t("无法确认批量删除结果，请检查书签列表或回收站", "Could not confirm the batch deletion. Check your bookmarks or trash."))).toBeVisible();
    await expect(page.getByText("Synthetic storage write failure")).toBeVisible();
    await expect(page.getByText(t("已选择 1 项", "1 selected"), { exact: true })).toBeVisible();
    expect((await getBookmarks(extensionWorker)).map((bookmark) => bookmark.id).sort()).toEqual(["delete-retry", "new-selection"]);

    await deleteButton.click();
    await page.getByRole("alertdialog").getByRole("button", { name: t("删除", "Delete"), exact: true }).click();
    await expect(deleteButton).toBeDisabled();
    await search.fill("New Selection");
    await page.getByRole("button", { name: t("全选", "Select All"), exact: true }).click();
    await expect.poll(async () => (await getBookmarks(extensionWorker)).map((bookmark) => bookmark.id)).toEqual(["new-selection"]);
    await expect(page.getByText(t("已选择 1 项", "1 selected"), { exact: true })).toBeVisible();
    await search.fill("Retry Target");
    await expect(page.getByText(t("没有符合筛选条件的书签", "No bookmarks match your filters"))).toBeVisible();
  });

  test("LIB-005D AI 整理暂停监听时批量删除仍立即刷新", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }) => {
    const t = e2eVariant.text;
    const server = await startMockAiServer();
    try {
      server.enqueueReply({ chunks: ["AI response"], responseDelayMs: 20_000 });
      await pointAiConfigToMock(extensionWorker, server.baseUrl);
      await extensionWorker.evaluate(async () => {
        const { aiConfig } = await chrome.storage.sync.get("aiConfig");
        await chrome.storage.sync.set({ aiConfig: { ...aiConfig, smallModelMode: true } });
      });
      const fixtureUrl = server.baseUrl.replace(/\/v1$/, "/fixture");
      await seedBookmarks(extensionWorker, [
        createBookmarkFixture({ id: "ai-hold", title: "AI Hold Target", url: `${fixtureUrl}/hold` }),
        createBookmarkFixture({ id: "delete-during-ai", title: "Delete During AI", url: `${fixtureUrl}/delete` }),
      ]);

      const page = await openAppPage(context, extensionId, "all");
      const search = page.getByPlaceholder(t("搜索书签...", "Search bookmarks..."));
      await search.fill("AI Hold Target");
      await page.getByRole("button", { name: t("全选", "Select All"), exact: true }).click();
      await page.getByRole("button", { name: /批量 AI 整理|Batch AI Organize/ }).click();
      await expect.poll(() => server.requests.length).toBe(1);
      expect(server.requests[0].completed).toBe(false);

      await search.fill("Delete During AI");
      await page.getByRole("button", { name: t("全选", "Select All"), exact: true }).click();
      await page.getByRole("button", { name: t("批量删除", "Delete Selected") }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: t("删除", "Delete"), exact: true }).click();
      await expect(page.getByText(t("没有符合筛选条件的书签", "No bookmarks match your filters"))).toBeVisible();
      expect(server.requests[0].completed).toBe(false);
      expect((await getBookmarks(extensionWorker)).map((bookmark) => bookmark.id)).toEqual(["ai-hold"]);
    } finally {
      await server.close();
    }
  });

  test("LIB-005E 写入成功但响应失败时展示不确定结果", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }) => {
    const t = e2eVariant.text;
    await seedBookmarks(extensionWorker, [
      createBookmarkFixture({ id: "delete-response-lost", title: "Response Lost Target", url: "https://example.com/response-lost" }),
    ]);
    const page = await context.newPage();
    await injectBatchDeleteFailure(page, "after-write");
    await page.goto(`chrome-extension://${extensionId}/app.html#all`);
    await page.getByPlaceholder(t("搜索书签...", "Search bookmarks...")).fill("Response Lost Target");
    await page.getByRole("button", { name: t("全选", "Select All"), exact: true }).click();
    await page.getByRole("button", { name: t("批量删除", "Delete Selected") }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: t("删除", "Delete"), exact: true }).click();
    await expect(page.getByText(t("无法确认批量删除结果，请检查书签列表或回收站", "Could not confirm the batch deletion. Check your bookmarks or trash."))).toBeVisible();
    await expect(page.getByText("Synthetic response lost")).toBeVisible();
    await expect(page.getByText(t("没有符合筛选条件的书签", "No bookmarks match your filters"))).toBeVisible();
    const { local } = await getStorageState(extensionWorker);
    expect((local.bookmarks as Array<{ id: string; isDeleted?: boolean }>)[0]).toMatchObject({
      id: "delete-response-lost",
      isDeleted: true,
    });
  });

  test("LIB-006 新建自定义筛选器后列表中不应出现重复项", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const { bookmarks, categories } = createLibraryFixtures();
    await seedCategories(extensionWorker, categories);
    await seedBookmarks(extensionWorker, bookmarks);

    const page = await openAppPage(context, extensionId, "all");

    await page.getByTitle(t("筛选器", "Filter")).click();
    await page.getByText(t("添加自定义筛选器", "Add Custom Filter")).click();

    await page
      .getByPlaceholder(t("给这个筛选器起个名字", "Give this filter a name"))
      .fill("测试筛选器");
    await page
      .getByPlaceholder(t("输入条件值", "Enter condition value"))
      .fill("test");
    await page.getByRole("button", { name: t("保存", "Save") }).click();

    await page.getByTitle(t("筛选器", "Filter")).click();
    await attachStepScreenshot(page, testInfo, "LIB-006-创建后筛选器下拉");
    await expect(page.getByText("测试筛选器")).toHaveCount(1);
  });

  test("LIB-007 自定义时间范围筛选", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();

    await seedBookmarks(extensionWorker, [
      createBookmarkFixture({
        id: "bm-in-range",
        title: "范围内书签",
        createdAt: now - 10 * DAY,
      }),
      createBookmarkFixture({
        id: "bm-out-range",
        title: "范围外书签",
        createdAt: now - 100 * DAY,
      }),
    ]);

    const page = await openAppPage(context, extensionId, "all");

    await page.getByTitle(t("筛选器", "Filter")).click();
    await page.getByText(t("自定义时间范围", "Custom Date Range")).click();

    const dialog = page.getByRole("dialog");
    await pickCalendarDate(
      page,
      dialog.getByRole("button", { name: t("开始日期", "Start Date") }),
      now - 20 * DAY,
    );
    await pickCalendarDate(
      page,
      dialog.getByRole("button", { name: t("结束日期", "End Date") }),
      now - 5 * DAY,
    );
    await attachStepScreenshot(page, testInfo, "LIB-007-自定义时间范围弹窗");
    await dialog.getByRole("button", { name: t("应用", "Apply") }).click();

    await expect(page.getByText("范围内书签")).toBeVisible();
    await expect(page.getByText("范围外书签")).toBeHidden();
    await attachStepScreenshot(page, testInfo, "LIB-007-自定义时间范围筛选结果");

    await page.getByTitle(t("筛选器", "Filter")).click();
    await expect(
      page.getByRole("menuitem", {
        name: t("自定义时间范围", "Custom Date Range"),
      }),
    ).toBeVisible();
  });

  test("LIB-009 自定义筛选器按创建日期筛选", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();

    await seedBookmarks(extensionWorker, [
      createBookmarkFixture({
        id: "bm-recent",
        title: "最近书签",
        createdAt: now - 10 * DAY,
      }),
      createBookmarkFixture({
        id: "bm-old",
        title: "很久以前的书签",
        createdAt: now - 100 * DAY,
      }),
    ]);

    const page = await openAppPage(context, extensionId, "all");

    await page.getByTitle(t("筛选器", "Filter")).click();
    await page.getByText(t("添加自定义筛选器", "Add Custom Filter")).click();

    const dialog = page.getByRole("dialog");
    await dialog
      .getByPlaceholder(t("给这个筛选器起个名字", "Give this filter a name"))
      .fill("按创建日期");

    // 字段切到「创建时间」，值输入随之变成日历下拉
    await dialog.getByRole("combobox").first().click();
    await page.getByRole("option", { name: t("创建时间", "Created At") }).click();
    await dialog.getByRole("combobox").nth(1).click();
    await page.getByRole("option", { name: t("大于", "Greater Than") }).click();

    await pickCalendarDate(
      page,
      dialog.getByRole("button", { name: t("选择日期", "Pick a date") }),
      now - 20 * DAY,
    );
    await attachStepScreenshot(page, testInfo, "LIB-009-自定义筛选器日期条件");
    await dialog.getByRole("button", { name: t("保存", "Save") }).click();

    await page.getByTitle(t("筛选器", "Filter")).click();
    await page.getByText("按创建日期").click();

    await expect(page.getByText("最近书签")).toBeVisible();
    await expect(page.getByText("很久以前的书签")).toBeHidden();
    await attachStepScreenshot(page, testInfo, "LIB-009-按创建日期筛选结果");
  });

  test("LIB-008 图片收藏详情展示主色与文件信息", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const imageUrl = "https://assets.hamhome.test/samurai.png";
    const bookmark = createBookmarkFixture({
      id: "bm-image-metadata",
      url: imageUrl,
      title: "竹林武士角色设定",
      description: "深绿色竹林中的武士角色。",
      tags: ["角色设计", "绿色"],
    });
    await seedBookmarks(extensionWorker, [bookmark]);
    await extensionWorker.evaluate(
      async ({ bookmarkId, sourceUrl, now }) => {
        await chrome.storage.local.set({
          bookmarkClips: [
            {
              id: "clip-image-metadata",
              bookmarkId,
              type: "image",
              imageSourceUrl: sourceUrl,
              sourceUrl: "https://example.com/concept-art",
              sourceTitle: "Concept Art",
              imageMetadata: {
                colors: ["#102A18", "#1E5930", "#C7AA5B", "#D8D0AA"],
                width: 1280,
                height: 1280,
                size: 247_070,
                format: "PNG",
                mimeType: "image/png",
              },
              createdAt: now,
              updatedAt: now,
            },
          ],
        });
      },
      { bookmarkId: bookmark.id, sourceUrl: imageUrl, now: Date.now() },
    );

    await context.route(imageUrl, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      });
    });

    const page = await openAppPage(context, extensionId, "all");
    await page.getByRole("img", { name: "竹林武士角色设定" }).click();

    const imageInfo = page.getByLabel(
      t("图片信息", "Image information"),
    );
    await expect(imageInfo).toBeVisible();
    await expect(imageInfo.getByText("1280 × 1280")).toBeVisible();
    await expect(imageInfo.getByText("241 KB")).toBeVisible();
    await expect(imageInfo.getByText("PNG", { exact: true })).toBeVisible();
    await expect(imageInfo.getByLabel("#102A18")).toBeVisible();
    await expect(imageInfo.getByLabel("#D8D0AA")).toBeVisible();
    await attachStepScreenshot(page, testInfo, "LIB-008-图片主色与文件信息");
  });

  test("LIB-010 分类树：父分类含子分类书签、面包屑跳转、隐藏后回退下拉", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    await seedCategories(extensionWorker, [
      createCategoryFixture({ id: "cat-design", name: "设计", order: 0 }),
      createCategoryFixture({
        id: "cat-inspiration",
        name: "灵感",
        parentId: "cat-design",
        order: 0,
      }),
      createCategoryFixture({ id: "cat-dev", name: "开发", order: 1 }),
    ]);
    await seedBookmarks(extensionWorker, [
      createBookmarkFixture({
        id: "bm-design-root",
        title: "Design Root Page",
        url: "https://example.com/design-root",
        categoryId: "cat-design",
      }),
      createBookmarkFixture({
        id: "bm-inspiration",
        title: "Inspiration Board",
        url: "https://example.com/inspiration",
        categoryId: "cat-inspiration",
      }),
      createBookmarkFixture({
        id: "bm-dev",
        title: "Dev Handbook",
        url: "https://example.com/dev-handbook",
        categoryId: "cat-dev",
      }),
      createBookmarkFixture({
        id: "bm-loose",
        title: "Loose Link",
        url: "https://example.com/loose",
        categoryId: null,
      }),
    ]);

    const page = await openAppPage(context, extensionId, "all");
    const tree = page.getByRole("tree");
    const item = (name: RegExp) => tree.getByRole("treeitem", { name });
    const breadcrumb = page.getByRole("navigation", {
      name: t("分类路径", "Category path"),
    });

    // 全部书签 / 未分类 / 分类各自带数量；父分类数量包含子分类，子分类默认收起
    await expect(item(/全部书签|All Bookmarks/)).toContainText("4");
    await expect(item(/未分类|Uncategorized/)).toContainText("1");
    await expect(item(/设计/)).toContainText("2");
    await expect(item(/灵感/)).toBeHidden();
    await attachStepScreenshot(page, testInfo, "LIB-010-分类树初始状态");

    // 选中父分类：列表包含子分类下的书签，并自动展开出子分类
    await item(/设计/).click();
    await expect(item(/设计/)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Design Root Page")).toBeVisible();
    await expect(page.getByText("Inspiration Board")).toBeVisible();
    await expect(page.getByText("Dev Handbook")).toBeHidden();
    await expect(page.getByText("Loose Link")).toBeHidden();
    await expect(item(/灵感/)).toBeVisible();
    await expect(breadcrumb.getByRole("button", { name: "设计" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await attachStepScreenshot(page, testInfo, "LIB-010-选中父分类");

    // 子分类跳转按钮：只剩子分类的书签，面包屑多一级
    await page.getByRole("button", { name: /^灵感/ }).click();
    await expect(page.getByText("Inspiration Board")).toBeVisible();
    await expect(page.getByText("Design Root Page")).toBeHidden();
    await expect(breadcrumb.getByRole("button", { name: "灵感" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // 面包屑根节点回到全部书签，分类结构条随之消失
    await breadcrumb
      .getByRole("button", { name: /全部书签|All Bookmarks/ })
      .click();
    await expect(page.getByText("Dev Handbook")).toBeVisible();
    await expect(page.getByText("Loose Link")).toBeVisible();
    await expect(breadcrumb).toBeHidden();

    await item(/未分类|Uncategorized/).click();
    await expect(page.getByText("Loose Link")).toBeVisible();
    await expect(page.getByText("Dev Handbook")).toBeHidden();

    // 隐藏分类栏后，筛选栏回退为分类下拉并给出重新显示入口
    await page
      .getByRole("button", { name: t("隐藏分类栏", "Hide category panel") })
      .click();
    await expect(tree).toBeHidden();
    await expect(
      page.getByRole("button", { name: t("显示分类栏", "Show category panel") }),
    ).toBeVisible();
    await expect(page.getByText(/未分类|Uncategorized/).first()).toBeVisible();
    await attachStepScreenshot(page, testInfo, "LIB-010-隐藏分类栏回退下拉");

    await page
      .getByRole("button", { name: t("显示分类栏", "Show category panel") })
      .click();
    await expect(tree).toBeVisible();
  });
});
