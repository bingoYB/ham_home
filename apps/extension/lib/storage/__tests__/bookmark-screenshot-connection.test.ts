import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("并发缩略图共用一次数据库打开操作，失败后可重试", async () => {
  const open = vi.fn(() => {
    const request = { error: new Error("open failed"), onerror: () => {} };
    queueMicrotask(() => request.onerror());
    return request;
  });
  vi.stubGlobal("storage", { defineItem: vi.fn() });
  vi.stubGlobal("indexedDB", { open });
  const { bookmarkScreenshotStorage } = await import("../bookmark-screenshot-storage");

  const results = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) => bookmarkScreenshotStorage.getThumbnail(String(i))),
  );
  expect(results.every((result) => result.status === "rejected")).toBe(true);
  expect(open).toHaveBeenCalledTimes(1);
  await expect(bookmarkScreenshotStorage.getThumbnail("retry")).rejects.toThrow("open failed");
  expect(open).toHaveBeenCalledTimes(2);
});
