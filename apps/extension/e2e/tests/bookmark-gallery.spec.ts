import { expect, test } from "../fixtures";
import { createBookmarkFixture } from "../helpers/factories";
import { openAppPage } from "../helpers/pages";
import { resetExtensionData, seedBookmarks } from "../helpers/storage";

test("LIB-012 视觉画廊仅挂载附近的行，换列和筛选后仍能访问首尾", async ({
  context, extensionId, extensionWorker, e2eVariant,
}) => {
  const t = e2eVariant.text;
  await resetExtensionData(extensionWorker, { settings: e2eVariant.settings });
  const bookmarks = Array.from({ length: 1_003 }, (_, i) =>
    createBookmarkFixture({
      id: `gallery-${i}`,
      title: `截图编号 ${i}`,
      createdAt: 1_735_689_600_000 - i * 1000,
    }),
  );
  await seedBookmarks(extensionWorker, bookmarks);
  // 只写元数据，覆盖缩略图缺失时的布局。真实图片的保存与显示由 CONTENT-004 覆盖。
  await extensionWorker.evaluate(async (ids) => {
    await chrome.storage.local.set({
      bookmarkScreenshotIndex: Object.fromEntries(ids.map((id) => [id, { bookmarkId: id }])),
    });
  }, bookmarks.filter((_, i) => i % 3 !== 1).map((bookmark) => bookmark.id));

  const page = await openAppPage(context, extensionId);
  await page.getByTitle(t("视觉画廊", "Visual Gallery")).click();
  const cards = page.locator("#main-content article");
  // Scroll the gallery's own viewport, not through a card: the gallery can
  // unmount a card between locating it and running the scroll.
  const viewport = page.locator("#main-content [data-radix-scroll-area-viewport]", { has: page.locator("article") }).last();
  const first = page.getByRole("heading", { name: bookmarks[0].title, exact: true });
  const last = page.getByRole("heading", { name: bookmarks[1002].title, exact: true });
  await expect(first).toBeInViewport();
  await expect(page.getByText(bookmarks[1].title, { exact: true })).toHaveCount(0);
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeLessThan(60);
  await cards.first().getByRole("checkbox").click();

  for (const width of [1440, 930, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(async () => {
      await viewport.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      return last.count();
    }).toBe(1);
    await expect(last).toBeInViewport();
    await expect(first).toHaveCount(0);
    expect(await cards.count()).toBeLessThan(60);
  }

  await viewport.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(first).toBeInViewport();
  await expect(cards.first().getByRole("checkbox")).toBeChecked();
  const input = page.getByPlaceholder(t("搜索书签...", "Search bookmarks..."));
  await input.fill(bookmarks[1002].title);
  await expect(cards).toHaveCount(1);
  await expect(last).toBeInViewport();
  await input.fill("");
  await expect(first).toBeInViewport();
  await expect(cards.first().getByRole("checkbox")).not.toBeChecked();
});
