import { extractPageText } from "./page-text";

const FETCH_TIMEOUT_MS = 8_000;
/** The text of nearly every page is within this. What follows is mostly scripts and comments. */
const MAX_HTML_BYTES = 600_000;
const DEFAULT_MAX_LENGTH = 5_000;

export interface FetchPageOptions {
  signal?: AbortSignal;
  /** The most characters to return. */
  maxLength?: number;
}

/** Many Chinese sites are not in UTF-8, and say so in the header or in the page. */
function decodeHtml(bytes: Uint8Array, contentType: string): string {
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 2_048));
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(start)?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

async function readHtml(response: Response): Promise<string> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType && !/html|xml|text\/plain/i.test(contentType)) throw new Error(`不是网页 (${contentType})`);
  const reader = response.body?.getReader();
  if (!reader) return "";

  const pieces: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_HTML_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    pieces.push(value);
    size += value.byteLength;
  }
  await reader.cancel();
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const piece of pieces) {
    bytes.set(piece, offset);
    offset += piece.byteLength;
  }
  return decodeHtml(bytes, contentType);
}

/**
 * Reads a page and returns what it is about as plain text. Needs a DOM, so it
 * runs in extension pages, not in the background.
 *
 * Example:
 * ```ts
 * const text = await fetchPageContentForAI("https://react.dev/learn", { maxLength: 1200, signal });
 * ```
 */
export async function fetchPageContentForAI(url: string, options: FetchPageOptions = {}): Promise<string> {
  const { signal, maxLength = DEFAULT_MAX_LENGTH } = options;
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { Accept: "text/html" },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw new Error(`页面抓取失败 (${response.status})`);
    const html = await readHtml(response);
    return extractPageText(new DOMParser().parseFromString(html, "text/html"), maxLength);
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error(error instanceof Error ? error.message : "页面内容抓取失败");
  }
}
