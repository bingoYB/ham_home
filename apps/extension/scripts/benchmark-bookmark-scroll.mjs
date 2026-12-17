/**
 * 在 apps/extension 下执行 node scripts/benchmark-bookmark-scroll.mjs [书签数] [截图数] [构建目录]
 * 每次创建临时 Chromium 配置，隔离外部网络。结果以 JSON Lines 输出，不对机器速度设 CI 阈值。
 */
import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { access } from "node:fs/promises";

const count = Number(process.argv[2] ?? 3000);
const screenshots = Number(process.argv[3] ?? count);
const build = resolve(process.argv[4] ?? ".output/chrome-mv3");
if (!Number.isSafeInteger(count) || count < 500 ||
    !Number.isSafeInteger(screenshots) || screenshots < 0 || screenshots > count) {
  throw new Error("书签数至少 500，截图数须在 0 到书签数之间");
}
await access(resolve(build, "manifest.json"));

async function seed({ count, screenshots }) {
  const icon = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const bookmarks = Array.from({ length: count }, (_, i) => ({
    id: "b" + i, title: "Demo " + i + " 开发者文档",
    description: "描述文本，前端后端技术分享。".repeat(i % 6 + 1),
    url: "https://example.test/doc/" + i, categoryId: null,
    tags: ["tag" + i % 15, "笔记"], favicon: icon, hasSnapshot: false,
    createdAt: 1735689600000 - i * 1000, updatedAt: 1735689600000 - i * 1000,
  }));
  await chrome.storage.sync.set({ settings: { language: "zh", theme: "light", updatedAt: Date.now() } });
  const bookmarkScreenshotIndex = {};
  if (screenshots) {
    // 使用相同小图控制解码成本，实际走 IndexedDB 和 Blob URL 读写路径。
    const blob = await (await fetch(icon)).blob();
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("hamhome-assets", 1);
      request.onupgradeneeded = () => {
        for (const name of ["screenshotThumbnails", "screenshotImages"]) {
          request.result.createObjectStore(name, { keyPath: "bookmarkId" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("screenshotThumbnails", "readwrite");
      const store = tx.objectStore("screenshotThumbnails");
      for (let i = 0; i < screenshots; i++) {
        const { id: bookmarkId, url: sourceUrl } = bookmarks[i];
        bookmarkScreenshotIndex[bookmarkId] = {
          bookmarkId, id: "s" + i, sourceUrl, width: 1440, height: 900, updatedAt: 1735689600000,
        };
        store.put({ bookmarkId, blob });
      }
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }
  await chrome.storage.local.set({ bookmarks, bookmarkScreenshotIndex });
}

async function scroll(viewport) {
  const frame = () => new Promise(requestAnimationFrame);
  const times = [];
  let previous = await frame();
  for (let i = 0; i < 90; i++) {
    viewport.scrollTop += 120;
    const time = await frame();
    times.push(time - previous);
    previous = time;
  }
  times.sort((a, b) => a - b);
  return {
    scrollTop: viewport.scrollTop,
    frameP95Ms: Number(times[Math.ceil(times.length * 0.95) - 1].toFixed(1)),
    framesOver25Ms: times.filter((t) => t > 25).length,
  };
}

async function jump(grid, lastTitle) {
  const viewport = grid.closest("[data-radix-scroll-area-viewport]");
  let size = grid.childElementCount;
  let peak = size;
  // 同一帧内可能挂载再立刻移除数千个隐藏的测量节点。
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      size += record.addedNodes.length - record.removedNodes.length;
      peak = Math.max(peak, size);
    }
  });
  observer.observe(grid, { childList: true });
  const start = performance.now();
  viewport.scrollTop = viewport.scrollHeight;
  try {
    for (let i = 0; i < 120; i++) {
      await new Promise(requestAnimationFrame);
      const end = Array.from(grid.children).find((el) => el.textContent.includes(lastTitle));
      if (!end || getComputedStyle(end).visibility === "hidden") continue;
      const rect = end.getBoundingClientRect();
      const box = viewport.getBoundingClientRect();
      if (rect.bottom > box.top && rect.top < box.bottom) {
        return { jumpMs: Math.round(performance.now() - start), peak };
      }
    }
    throw new Error("滚到底部未看到最后一张卡片");
  } finally {
    observer.disconnect();
  }
}

const context = await chromium.launchPersistentContext("", {
  channel: "chromium", headless: true, viewport: { width: 1440, height: 900 },
  args: ["--disable-extensions-except=" + build, "--load-extension=" + build, "--no-first-run"],
});
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate(seed, { count, screenshots });
  await new Promise((resolve) => setTimeout(resolve, 350));
  const page = await context.newPage();
  await page.route(/^https?:/, (route) => route.abort());
  const session = await context.newCDPSession(page);
  await session.send("Performance.enable");
  const taskTime = async () => {
    const { metrics } = await session.send("Performance.getMetrics");
    return metrics.find((metric) => metric.name === "TaskDuration").value;
  };
  await page.goto(new URL("app.html#all", worker.url()).href);
  await page.waitForFunction(() => document.querySelector('.masonry > [role=listitem]:not([style*="hidden"])'));
  console.log(JSON.stringify({
    build, count, screenshots, browser: context.browser()?.version(),
    firstCardMs: await page.evaluate(() => Math.round(performance.now())),
  }));

  const views = [
    ["grid", "卡片视图", ".masonry > [role=listitem]"],
    ["list", "列表视图", "[data-testid=bookmark-virtual-list] [data-index]"],
    ["gallery", "视觉画廊", "#main-content article"],
  ];
  for (const [view, title, selector] of views) {
    if (view === "gallery" && !screenshots) continue;
    if (view !== "grid") await page.getByTitle(title, { exact: true }).click();
    const items = page.locator(selector);
    await items.first().waitFor({ state: "attached" });
    const viewport = await items.first().evaluateHandle((el) => el.closest("[data-radix-scroll-area-viewport]"));
    await viewport.evaluate((el) => { el.scrollTop = 0; });
    await page.waitForTimeout(500);
    await session.send("HeapProfiler.collectGarbage");
    const start = await taskTime();
    const frames = await viewport.evaluate(scroll);
    const taskMs = Math.round(((await taskTime()) - start) * 1000);
    await page.waitForTimeout(400);
    await session.send("HeapProfiler.collectGarbage");
    const heap = await session.send("Runtime.getHeapUsage");
    const result = {
      view, ...frames, taskMs, mounted: await items.count(),
      elements: await page.evaluate(() => document.getElementsByTagName("*").length),
      heapMiB: Number((heap.usedSize / 1048576).toFixed(1)),
    };
    if (view === "grid") {
      Object.assign(result, await page.locator(".masonry").evaluate(jump, "Demo " + (count - 1) + " "));
    }
    console.log(JSON.stringify(result));
    await viewport.evaluate((el) => { el.scrollTop = 0; });
    await viewport.dispose();
    await page.waitForTimeout(400);
  }
} finally {
  await context.close();
}
