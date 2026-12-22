import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { createCategoryFixture } from "../helpers/factories";
import { pointAiConfigToMock, startMockAiServer } from "../helpers/mock-ai-server";
import { openAppPage, openControlledPopupPage } from "../helpers/pages";
import { getStorageState, resetExtensionData, seedCategories } from "../helpers/storage";

async function addEndpoint(page: Page, provider: RegExp): Promise<void> {
  await page.getByRole("button", { name: /添加端点|Add endpoint/ }).click();
  await page.getByRole("menuitem", { name: provider }).click();
}

test("a feature runs on the endpoint chosen for it, with that endpoint's own settings", async ({
  context,
  extensionId,
  extensionWorker,
  e2eVariant,
}) => {
  await resetExtensionData(extensionWorker, { settings: e2eVariant.settings });
  await seedCategories(extensionWorker, [createCategoryFixture({ id: "cat-dev", name: "开发" })]);
  const main = await startMockAiServer();
  const small = await startMockAiServer();

  try {
    await pointAiConfigToMock(extensionWorker, main.baseUrl);
    for (const response of ["OK", "测试标题", "页面介绍书签管理。", "开发", "书签\n工具"]) {
      small.enqueueReply({ chunks: [response] });
    }

    const page = await openAppPage(context, extensionId, "settings");
    await expect(page.locator("#provider")).toBeVisible();
    await expect(page.locator("#aiScenario-save")).toHaveCount(0);

    // The new endpoint opens at once; the first one folds into a row.
    await addEndpoint(page, /^(自定义|Custom)$/);
    const rows = page.getByTestId("ai-endpoint");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(/默认|Default/);
    await expect(rows.nth(1)).toContainText(/缺少 API Key|API key missing/);
    await page.locator("#endpointName").fill("Small one");
    await page.getByTestId("ai-api-key").fill("small-endpoint-key");
    await page.locator("#baseUrl").fill(small.baseUrl);
    await page.locator("#model").fill("small-model");
    await page.getByRole("button", { name: /测试连接|Test Connection/ }).first().click();
    await expect(page.getByText(/^(连接成功|Connected)/)).toBeVisible();
    await expect(rows.nth(1)).toContainText("Small one");
    await expect(rows.nth(1)).not.toContainText(/缺少 API Key|API key missing/);
    await page.getByText(/高级设置|Advanced Settings/).locator("..").getByRole("button").click();
    await page.getByRole("switch", { name: /小模型兼容模式|Small model compatibility mode/ }).click();

    await page.locator("#aiScenario-save").click();
    await page.getByRole("option", { name: "small-model" }).click();
    await expect.poll(async () => (await getStorageState(extensionWorker)).sync.aiEndpoints).toMatchObject({
      endpoints: [{ provider: "custom", name: "Small one", model: "small-model", smallModelMode: true }],
      scenarios: { save: { model: "small-model" } },
    });

    const popup = await openControlledPopupPage(context, extensionId, {
      tabId: 9951,
      url: "https://endpoints.e2e.test/article",
      title: "Original page",
      content: {
        url: "https://endpoints.e2e.test/article",
        title: "Original page",
        content: "",
        htmlContent: "",
        textContent: "This page describes a bookmark manager.",
        excerpt: "A bookmark tool",
        favicon: "",
      },
    });
    await expect(popup.getByLabel(/标题|Title/)).toHaveValue("测试标题");
    await expect(popup.getByLabel(/摘要|Summary/)).toHaveValue("页面介绍书签管理。");
    await expect(popup.getByText("工具", { exact: true })).toBeVisible();
    // One connection test and the four fields of small model mode, none of it at the default endpoint.
    expect(small.requests.map((request) => request.body.model)).toEqual(Array(5).fill("small-model"));
    expect(main.requests).toHaveLength(0);

    // The key is in the harness vault only.
    expect(JSON.stringify(await getStorageState(extensionWorker))).not.toContain("small-endpoint-key");
  } finally {
    await Promise.all([main.close(), small.close()]);
  }
});

test("the default endpoint can be changed, and a deleted one leaves nothing behind", async ({
  context,
  extensionId,
  extensionWorker,
  e2eVariant,
}) => {
  await resetExtensionData(extensionWorker, { settings: e2eVariant.settings });
  const main = await startMockAiServer();
  const other = await startMockAiServer();

  try {
    await pointAiConfigToMock(extensionWorker, main.baseUrl);
    const page = await openAppPage(context, extensionId, "settings");
    await addEndpoint(page, /Ollama/);
    await page.locator("#baseUrl").fill(other.baseUrl);
    await page.locator("#model").fill("other-model");
    await page.locator("#aiScenario-tabs").click();
    await page.getByRole("option", { name: "e2e-chat-model" }).click();

    await page.getByRole("button", { name: /设为默认|Set as default/ }).click();
    const rows = page.getByTestId("ai-endpoint");
    await expect(rows.nth(0)).toContainText(/Ollama.*(默认|Default)/s);
    // The form being edited stays open, and what was typed before is kept.
    await expect(page.locator("#model")).toHaveValue("other-model");
    await expect.poll(async () => (await getStorageState(extensionWorker)).sync).toMatchObject({
      aiConfig: { provider: "ollama", baseUrl: other.baseUrl, model: "other-model" },
      aiEndpoints: {
        endpoints: [{ id: "custom", baseUrl: main.baseUrl, model: "e2e-chat-model" }],
        scenarios: { tabs: { endpointId: "custom" } },
      },
    });
    await expect.poll(async () => (await getStorageState(extensionWorker)).local.aiStatus)
      .toMatchObject({ configured: true, endpoint: other.baseUrl, modelId: "other-model" });

    await rows.nth(1).getByRole("button").first().click();
    await page.getByRole("button", { name: /删除端点|Delete endpoint/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: /^(删除|Delete)$/ }).click();
    await expect(page.locator("#provider")).toContainText("Ollama");
    await expect.poll(async () => (await getStorageState(extensionWorker)).sync.aiEndpoints)
      .toEqual({ endpoints: [], scenarios: {} });

    // Its key went with it: the same provider starts without one.
    await addEndpoint(page, /^(自定义|Custom)$/);
    await expect(page.getByTestId("ai-api-key")).toHaveAttribute("placeholder", "sk-...");
  } finally {
    await Promise.all([main.close(), other.close()]);
  }
});
