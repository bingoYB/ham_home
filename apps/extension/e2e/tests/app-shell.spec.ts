import { test, expect } from "../fixtures";
import { createLibraryFixtures } from "../helpers/factories";
import { attachStepScreenshot, openAppPage, expectHash } from "../helpers/pages";
import {
  resetExtensionData,
  seedBookmarks,
  seedCategories,
} from "../helpers/storage";

test.describe("APP 核心壳层与导航", () => {
  test.beforeEach(async ({ extensionWorker, e2eVariant }) => {
    await resetExtensionData(extensionWorker, { settings: e2eVariant.settings });
  });

  test("APP-002 空数据首页引导", async ({
    context,
    extensionId,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const page = await openAppPage(context, extensionId, "all");

    await expect(page.getByText(t("暂无书签", "No bookmarks yet"))).toBeVisible();
    await expect(page.getByText(t("你有 0 个书签", "You have 0 bookmark")).first()).toBeVisible();
    await attachStepScreenshot(page, testInfo, "APP-002-空数据首页");

    await page.getByRole("button", { name: /导入\/导出|导入数据|Import\/Export|Import Data/ }).click();
    await expectHash(page, "import-export");
    await expect(page.getByText(t("导出数据", "Export Data"))).toBeVisible();
    await attachStepScreenshot(page, testInfo, "APP-002-导入导出入口");

    await page.goto(page.url().replace(/#.*/, "#all"));
    await page.getByRole("button", { name: /WebDAV 同步|WebDAV Sync/ }).click();
    await expectHash(page, "settings?tab=storage");
    await page.getByRole("tab", { name: /存储管理|Storage/ }).click();
    await expect(page.getByRole("tab", { name: /存储管理|Storage/ })).toHaveAttribute(
      "data-state",
      "active",
    );
    await attachStepScreenshot(page, testInfo, "APP-002-WebDAV存储入口");
  });

  test("APP-003 侧边栏导航和直接路由", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const { bookmarks, categories } = createLibraryFixtures();
    await seedCategories(extensionWorker, categories);
    await seedBookmarks(extensionWorker, bookmarks.slice(0, 2));

    const page = await openAppPage(context, extensionId, "all");

    const routes = [
      { text: t("工作空间", "Workspaces"), hash: "workspaces", marker: t("暂无工作空间", "No workspaces yet") },
      { text: t("Tab 分组", "Tab Groups"), hash: "tab-groups", marker: t("浏览器 Tab 分组", "Browser Tab Groups") },
      { text: t("分类", "Categories"), hash: "categories", marker: t("分类", "Category") },
      { text: t("标签", "Tags"), hash: "tags", marker: t("标签统计", "Tag Statistics") },
      { text: t("隐私", "Privacy"), hash: "privacy", marker: t("数据存储", "Data Storage") },
      { text: t("导入/导出", "Import/Export"), hash: "import-export", marker: t("导出数据", "Export Data") },
      { text: t("回收站", "Trash"), hash: "trash", marker: t("回收站是空的", "Trash is empty") },
      { text: t("设置", "Settings"), hash: "settings", marker: t("AI 配置", "AI Config") },
      { text: t("关于", "About"), hash: "about", marker: "HamHome" },
      { text: t("我的收藏", "My Collection"), hash: "all", marker: "React Docs" },
    ];

    for (const route of routes) {
      await page.getByText(route.text, { exact: true }).first().click();
      await expectHash(page, route.hash);
      await expect(page.getByText(route.marker).first()).toBeVisible();
    }
    await attachStepScreenshot(page, testInfo, "APP-003-侧边栏路由完成");

    await page.goto(page.url().replace(/#.*/, "#settings?tab=storage"));
    await page.reload();
    await expectHash(page, "settings?tab=storage");
    await page.getByRole("tab", { name: /存储管理|Storage/ }).click();
    await expect(page.getByRole("tab", { name: /存储管理|Storage/ })).toHaveAttribute(
      "data-state",
      "active",
    );
    await attachStepScreenshot(page, testInfo, "APP-003-直接路由存储Tab");
  });

  test("APP-004 侧边栏收起为图标列并可展开", async ({
    context,
    extensionId,
    extensionWorker,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const { bookmarks, categories } = createLibraryFixtures();
    await seedCategories(extensionWorker, categories);
    await seedBookmarks(extensionWorker, bookmarks.slice(0, 2));

    const page = await openAppPage(context, extensionId, "all");
    const sidebar = page.locator('[data-slot="sidebar"]');
    const container = page.locator('[data-slot="sidebar-container"]');
    const trigger = page.locator('[data-slot="sidebar-trigger"]');
    const width = async () => (await container.boundingBox())!.width;

    await expect(sidebar).toHaveAttribute("data-state", "expanded");
    expect(await width()).toBeGreaterThan(200);

    // 收起后只留图标列，而不是整个侧边栏消失
    await trigger.click();
    await expect(sidebar).toHaveAttribute("data-state", "collapsed");
    await expect(sidebar).toHaveAttribute("data-collapsible", "icon");
    await expect.poll(width).toBeLessThan(100);

    // 导航仍在图标列里，悬停给出名称提示，点击可切换页面
    const workspacesIcon = container.locator('a[href="#workspaces"]');
    await expect(workspacesIcon).toBeVisible();
    await workspacesIcon.hover();
    await expect(page.getByRole("tooltip")).toContainText(t("工作空间", "Workspaces"));
    await workspacesIcon.click();
    await expectHash(page, "workspaces");

    // 底部摘要卡片变成图标按钮，文字说明不再占位
    await expect(
      container.getByRole("button", { name: t("存储", "Storage") }),
    ).toBeVisible();
    await expect(container.getByText(t("存储", "Storage"), { exact: true })).toBeHidden();
    await attachStepScreenshot(page, testInfo, "APP-004-侧边栏图标列");

    await trigger.click();
    await expect(sidebar).toHaveAttribute("data-state", "expanded");
    await expect.poll(width).toBeGreaterThan(200);
  });

  test("APP-005 侧边栏菜单按用途分组", async ({
    context,
    extensionId,
    e2eVariant,
  }, testInfo) => {
    const t = e2eVariant.text;
    const page = await openAppPage(context, extensionId, "all");
    const container = page.locator('[data-slot="sidebar-container"]');
    const separators = container.locator('[data-slot="sidebar-separator"]');

    const groups = [
      { name: t("收藏", "Bookmarks"), views: ["all", "read-later", "categories", "tags"] },
      { name: t("浏览", "Browsing"), views: ["tabs", "tab-groups", "workspaces"] },
      { name: t("数据维护", "Maintenance"), views: ["health", "import-export", "trash"] },
      { name: t("系统", "System"), views: ["settings", "privacy", "about"] },
    ];

    for (const { name, views } of groups) {
      const group = container.getByRole("group", { name, exact: true });
      await expect(group.getByText(name, { exact: true })).toBeVisible();
      const hrefs = await group
        .locator('[data-sidebar="menu-button"]')
        .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
      expect(hrefs).toEqual(views.map((view) => `#${view}`));
    }
    await expect(separators.first()).toBeHidden();
    await attachStepScreenshot(page, testInfo, "APP-005-菜单分组");

    // 图标列里放不下组名，改用分隔线区分
    await page.locator('[data-slot="sidebar-trigger"]').click();
    await expect(separators).toHaveCount(groups.length - 1);
    await expect(separators.first()).toBeVisible();

    // 被隐藏的组名不能挡住上一组最后一项的点击
    const tagsIcon = container.locator('a[href="#tags"]');
    await expect.poll(async () => (await tagsIcon.boundingBox())!.width).toBe(32);
    const box = (await tagsIcon.boundingBox())!;
    // 分隔线与图标对齐，不溢出图标列（收起动画结束后宽度才稳定）
    await expect
      .poll(async () => (await separators.first().boundingBox())!.width)
      .toBeLessThanOrEqual(box.width + 2);
    expect((await separators.first().boundingBox())!.x).toBe(box.x);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 2);
    await expectHash(page, "tags");
    await attachStepScreenshot(page, testInfo, "APP-005-图标列分隔线");
  });
});
