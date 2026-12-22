// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchPageContentForAI } from "../fetch-page-content";

describe("fetchPageContentForAI", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("aborts an in-flight page fetch when analysis is cancelled", async () => {
    const fetchMock = vi.fn((_url: string, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
      options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const pending = fetchPageContentForAI("https://example.com", { signal: controller.signal });

    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
  });

  it("does not fetch when already cancelled", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();

    await expect(fetchPageContentForAI("https://example.com", { signal: controller.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  const serve = (body: BodyInit, contentType = "text/html") =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { headers: { "content-type": contentType } })));
  /** "中文网页" in GBK. */
  const GBK_TEXT = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4, 0xcd, 0xf8, 0xd2, 0xb3]);
  const join = (...parts: Array<string | Uint8Array>) =>
    new Uint8Array(parts.flatMap((part) => [...(typeof part === "string" ? new TextEncoder().encode(part) : part)]));

  it("reads a page in the encoding its header or the page itself names", async () => {
    serve(join("<p>", GBK_TEXT, "</p>"), "text/html; charset=gb2312");
    await expect(fetchPageContentForAI("https://example.com")).resolves.toBe("中文网页");
    serve(join('<meta http-equiv="Content-Type" content="text/html; charset=gbk"><p>', GBK_TEXT, "</p>"));
    await expect(fetchPageContentForAI("https://example.com")).resolves.toBe("中文网页");
    serve("<p>中文网页</p>", "text/html; charset=no-such-charset");
    await expect(fetchPageContentForAI("https://example.com")).resolves.toBe("中文网页");
  });

  it("stops reading a very long page", async () => {
    let sent = 0;
    const cancel = vi.fn();
    serve(new ReadableStream({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode(sent++ === 0 ? "<p>The start of the page</p>" : " ".repeat(100_000)));
      },
      cancel,
    }));
    await expect(fetchPageContentForAI("https://example.com", { maxLength: 9 })).resolves.toBe("The start");
    expect(cancel).toHaveBeenCalled();
    expect(sent).toBeLessThan(10);
  });

  it("does not read files that are no pages, or pages that are not there", async () => {
    serve("%PDF-1.7", "application/pdf");
    await expect(fetchPageContentForAI("https://example.com/a.pdf")).rejects.toThrow("application/pdf");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    await expect(fetchPageContentForAI("https://example.com")).rejects.toThrow("404");
  });
});
