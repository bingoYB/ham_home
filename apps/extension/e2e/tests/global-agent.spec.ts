import type { Locator, Page, Worker } from "@playwright/test";
import { test as base, expect } from "../fixtures";
import {
  pointAiConfigToMock,
  startMockAiServer,
  type MockAiServer,
} from "../helpers/mock-ai-server";
import { attachStepScreenshot, openAppPage } from "../helpers/pages";
import { resetExtensionData } from "../helpers/storage";
import type { E2EVariant } from "../helpers/variants";

const test = base.extend<{ mockAi: MockAiServer }>({
  mockAi: async ({}, use) => {
    const server = await startMockAiServer();
    await use(server);
    await server.close();
  },
});

type Text = E2EVariant["text"];

/** Mock answer streamed piece by piece; "第一段"/"firstpart" arrives early, "结束标记"/"endmarker" last. */
const ANSWER_CHUNKS: Record<E2EVariant["language"], string[]> = {
  zh: ["流式", "回答", "第一段", "已经", "到达", "，", "后续", "内容", "正在", "逐步", "生成", "，", "结束标记"],
  en: ["Streamed", " answer", " firstpart", " has", " arrived,", " more", " text", " keeps", " coming", " in,", " endmarker"],
};

const placeholder = (t: Text) => t("问插件功能、配置项或书签...", "Ask about features, settings, or bookmarks...");

/** The collapsed launcher bar's input. */
function launcher(scope: Page | Locator, t: Text) {
  return scope.getByLabel(placeholder(t)).first();
}

/** The open chat's message box. */
function composer(scope: Page | Locator, t: Text) {
  return scope.getByPlaceholder(placeholder(t)).last();
}

/** Keys move into the harness vault in the background; wait until AI is usable. */
async function waitForAIStatus(worker: Worker, configured: boolean) {
  await expect
    .poll(() => worker.evaluate(async () => (await chrome.storage.local.get("aiStatus")).aiStatus?.configured ?? false))
    .toBe(configured);
}

test.describe("全局助手（pi-web-harness）", () => {
  test.beforeEach(async ({ extensionWorker, e2eVariant, mockAi }) => {
    await resetExtensionData(extensionWorker, { settings: e2eVariant.settings });
    await pointAiConfigToMock(extensionWorker, mockAi.baseUrl);
    await waitForAIStatus(extensionWorker, true);
  });

  test("AGENT-001 回答实时流式显示并保存到会话", async ({
    context,
    extensionId,
    e2eVariant,
    mockAi,
  }, testInfo) => {
    const t = e2eVariant.text;
    const question = t("帮我总结最近的收藏", "Summarize my recent saves");
    const firstPart = t("第一段", "firstpart");
    const endMarker = t("结束标记", "endmarker");
    mockAi.enqueueReply({ chunks: ANSWER_CHUNKS[e2eVariant.language], chunkDelayMs: 300 });

    const page = await openAppPage(context, extensionId, "all");
    await launcher(page, t).fill(question);
    await launcher(page, t).press("Enter");

    // Part of the answer shows while the run is still going (the stop button is there).
    const stop = page.getByTestId("cancel");
    await expect(page.getByText(firstPart)).toBeVisible();
    await expect(stop).toBeVisible();
    await expect(page.getByText(endMarker)).toHaveCount(0);
    await expect(page.locator('[data-shape="bot"]').first()).toHaveAttribute("data-state", "working");
    await attachStepScreenshot(page, testInfo, "AGENT-001-流式输出中");

    await expect(page.getByText(endMarker)).toBeVisible({ timeout: 15_000 });
    await expect(stop).toHaveCount(0);
    await attachStepScreenshot(page, testInfo, "AGENT-001-回答完成");

    // The composer sized itself while the window was still collapsed; it must
    // still fit a line, or its placeholder is cut off.
    const composerFitsALine = () =>
      page.getByTestId("prompt").evaluate((field) => {
        const style = getComputedStyle(field);
        return field.getBoundingClientRect().height >= parseFloat(style.lineHeight || style.fontSize);
      });
    await expect.poll(composerFitsALine).toBe(true);

    const sent = mockAi.requests.find((request) => JSON.stringify(request.body.messages).includes(question));
    expect(sent?.body.stream).toBe(true);

    // The conversation is stored by the harness and listed after a reload.
    await page.reload();
    await launcher(page, t).press("Enter");
    await page.getByTestId("sessions-toggle").click();
    await page.getByTestId("session-item").filter({ hasText: question }).first().click();
    await expect(page.getByText(endMarker)).toBeVisible();
  });

  test("AGENT-002 中途停止生成", async ({ context, extensionId, e2eVariant, mockAi }, testInfo) => {
    const t = e2eVariant.text;
    const chunks = ANSWER_CHUNKS[e2eVariant.language];
    mockAi.enqueueReply({ chunks: [...chunks, ...chunks, ...chunks], chunkDelayMs: 300 });

    const page = await openAppPage(context, extensionId, "all");
    await launcher(page, t).fill(t("把所有书签整理一遍", "Tidy up all my bookmarks"));
    await launcher(page, t).press("Enter");
    await expect(page.getByText(t("第一段", "firstpart")).first()).toBeVisible();
    await page.getByTestId("cancel").click();

    await expect(page.getByTestId("cancel")).toHaveCount(0);
    await expect.poll(() => mockAi.requests.some((request) => request.aborted)).toBe(true);
    await expect(composer(page, t)).toBeEnabled();
    await attachStepScreenshot(page, testInfo, "AGENT-002-停止后恢复输入");
  });

  test("AGENT-004 本设备没有 Key 时引导去设置，配置后恢复", async ({
    context, extensionId, extensionWorker, e2eVariant, mockAi,
  }, testInfo) => {
    const t = e2eVariant.text;
    // Keys stay on the device that saved them: a provider without one here is not usable.
    await extensionWorker.evaluate(async () => {
      const { aiConfig } = await chrome.storage.sync.get("aiConfig");
      await chrome.storage.sync.set({ aiConfig: { ...aiConfig, provider: "mistral", baseUrl: "", model: "" } });
    });
    await waitForAIStatus(extensionWorker, false);

    const page = await openAppPage(context, extensionId);
    await launcher(page, t).press("Enter");
    await expect(page.getByText(t("还没有配置 AI 模型", "No AI model is set up yet"))).toBeVisible();
    // The empty state's button (a suggestion chip with the same label sits below it).
    await expect(page.getByRole("button", { name: t("打开 AI 设置", "Open AI settings") }).first()).toBeVisible();
    await attachStepScreenshot(page, testInfo, "AGENT-004-未配置");

    await pointAiConfigToMock(extensionWorker, mockAi.baseUrl);
    await waitForAIStatus(extensionWorker, true);
    await expect(page.getByText(t("还没有配置 AI 模型", "No AI model is set up yet"))).toHaveCount(0);
    mockAi.enqueueReply({ chunks: ["OK"] });
    await composer(page, t).fill(t("重试", "Try again"));
    await composer(page, t).press("Enter");
    await expect(page.locator('[data-role="assistant"]').filter({ hasText: "OK" }).first()).toBeVisible();
  });

  test("AGENT-003 页内书签面板中的对话", async ({ context, e2eVariant, mockAi }, testInfo) => {
    const t = e2eVariant.text;
    const page = await context.newPage();
    await page.setViewportSize({ width: 1100, height: 760 });
    const url = "https://agent-panel.e2e.test/";
    await page.route(url, (route) => route.fulfill({ contentType: "text/html", body: "<main>Bookmarks</main>" }));
    await page.goto(url);
    const panelTrigger = page.getByTitle(t("打开书签面板", "Open Bookmark Panel"));
    await expect(panelTrigger).toBeAttached();
    await page.bringToFront();
    await page.mouse.move(2, 380);
    await panelTrigger.click();

    const host = page.locator("hamhome-bookmark-panel");
    const answer = t("找到了最近收藏的设计资料。", "Here are your recent design references.");
    mockAi.enqueueReply({ chunks: [answer] });
    await launcher(host, t).fill(t("帮我找出最近收藏的设计资料", "Find recently saved design references"));
    await launcher(host, t).press("Enter");
    await expect(page.locator('[data-role="assistant"]').filter({ hasText: answer }).first()).toBeVisible();
    await attachStepScreenshot(page, testInfo, "AGENT-003-页内对话");

    // Closing keeps the conversation; the launcher bar comes back.
    await page.getByRole("button", { name: t("关闭", "Close"), exact: true }).first().click();
    await expect(launcher(host, t)).toBeVisible();
  });
});
