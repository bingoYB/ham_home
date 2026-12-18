import { expect, test } from "../fixtures";
import { createBookmarkFixture } from "../helpers/factories";
import { openAppPage } from "../helpers/pages";
import { resetExtensionData, seedBookmarks } from "../helpers/storage";

test("主库和页内书签面板支持元数据拼音搜索", async ({
  context,
  extensionId,
  extensionWorker,
  e2eVariant,
}) => {
  const title = createBookmarkFixture({ id: "pinyin-title", title: "重庆旅游指南" });
  const description = createBookmarkFixture({
    id: "pinyin-description",
    title: "Rail guide",
    description: "铁路运行图",
  });
  const tag = createBookmarkFixture({
    id: "pinyin-tag",
    title: "Reference",
    tags: ["资料归档"],
  });
  const bodyOnly = createBookmarkFixture({
    id: "pinyin-body",
    title: "Body only",
    content: "重庆旅游指南",
  });
  await resetExtensionData(extensionWorker, { settings: e2eVariant.settings });
  await seedBookmarks(extensionWorker, [title, description, tag, bodyOnly]);

  const t = e2eVariant.text;
  const library = await openAppPage(context, extensionId, "all");
  const host = await context.newPage();
  const hostUrl = "https://panel-pinyin.e2e.test/";
  await host.route(hostUrl, (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Pinyin search test</h1>" }),
  );
  await host.goto(hostUrl);
  const panelTrigger = host.getByTitle(t("打开书签面板", "Bookmark panel"));
  // The trigger shows on a mouse move after the content UI has mounted.
  await expect(panelTrigger).toBeAttached();
  await host.bringToFront();
  await host.mouse.move(2, 120);
  await panelTrigger.click();
  const panel = host.locator('[data-slot="bookmark-panel"]');

  const surfaces = [library.locator("#main-content"), panel];
  const cases = [
    ["Chóng Qìng", title.title],
    ["cq", title.title],
    ["tieluyunxingtu", description.title],
    ["tlyxt", description.title],
    ["ziliaoguidang", tag.title],
    ["重庆", title.title],
    ["Rail guide", description.title],
    ["zlgd", tag.title],
  ];
  for (const surface of surfaces) {
    const input = surface.getByPlaceholder(t("搜索书签...", "Search bookmarks..."));
    for (const [query, expectedTitle] of cases) {
      await input.fill(query);
      await expect(surface.getByText(expectedTitle, { exact: true })).toBeVisible();
      await expect(surface.getByText(bodyOnly.title, { exact: true })).toBeHidden();
    }
  }

  await seedBookmarks(extensionWorker, [
    title,
    { ...description, tags: tag.tags },
    { ...tag, tags: [] },
    bodyOnly,
  ]);
  for (const surface of surfaces) {
    await expect(surface.getByText(description.title, { exact: true })).toBeVisible();
    await expect(surface.getByText(tag.title, { exact: true })).toBeHidden();
  }
});
