import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Worker } from "@playwright/test";
import { E2E_EXTENSION_CONFIG } from "../e2e.config";

export interface MockChatReply {
  /** Text pieces streamed one by one; joined for non-streaming requests. */
  chunks: string[];
  /** Delay before each streamed chunk, so tests can watch text arrive. */
  chunkDelayMs?: number;
  /** Delay the response (before the first streamed chunk), allowing cancellation to be observed. */
  responseDelayMs?: number;
  /** Refuses the request with this HTTP status and message instead of answering it. */
  error?: { status: number; message: string };
}

export interface MockChatRequest {
  body: {
    model?: string;
    stream?: boolean;
    messages?: Array<{ role: string; content: unknown }>;
    tools?: unknown[];
  };
  /** The client closed the connection before the whole reply was sent. */
  aborted: boolean;
  /** The whole reply was sent. */
  completed: boolean;
}

export interface MockAiServer {
  /** OpenAI-compatible base URL, e.g. `http://127.0.0.1:53211/v1`. */
  baseUrl: string;
  /** Chat completion requests in arrival order. */
  requests: MockChatRequest[];
  /** Queues the reply for the next chat completion; the last queued reply is reused. */
  enqueueReply(reply: MockChatReply): void;
  /**
   * Answers every chat completion by its prompt, for requests that arrive in no
   * certain order. Takes the place of the queued replies.
   */
  answerWith(answer: (prompt: string, index: number) => MockChatReply): void;
  close(): Promise<void>;
}

const DEFAULT_REPLY: MockChatReply = { chunks: ["OK"] };
/** A page as `/fixture/*` serves it: what it is about, between parts that every page of a site repeats. */
const FIXTURE_PAGE = `<html><body><nav>Fixture navigation</nav>
<main><p>A page about bookmark management.</p></main><footer>Fixture footer</footer></body></html>`;

/**
 * Starts a local OpenAI-compatible `/v1/chat/completions` mock on a free
 * port. Streaming requests get SSE chunks with `chunkDelayMs` between them,
 * so a test can observe a streamed answer and stop it halfway; other paths
 * return 404.
 *
 * Example:
 * ```ts
 * const server = await startMockAiServer();
 * server.enqueueReply({ chunks: ["Hello", " world"], chunkDelayMs: 200 });
 * await pointAiConfigToMock(extensionWorker, server.baseUrl);
 * ```
 */
export async function startMockAiServer(): Promise<MockAiServer> {
  const requests: MockChatRequest[] = [];
  const replies: MockChatReply[] = [];
  const nextReply = () => (replies.length > 1 ? replies.shift()! : replies[0] ?? DEFAULT_REPLY);
  let answer: ((prompt: string, index: number) => MockChatReply) | undefined;

  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
    }
    if (req.method === "GET" && req.url?.startsWith("/fixture/")) {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(FIXTURE_PAGE);
      return;
    }
    if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }

    const request: MockChatRequest = { body: JSON.parse(raw || "{}"), aborted: false, completed: false };
    requests.push(request);
    res.on("close", () => {
      request.aborted = !request.completed;
    });

    const reply = answer?.(promptOf(request), requests.length - 1) ?? nextReply();
    if (reply.responseDelayMs) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, reply.responseDelayMs);
        res.once("close", () => { clearTimeout(timer); resolve(); });
      });
      if (res.destroyed) return;
    }
    if (reply.error) {
      res.writeHead(reply.error.status, { "content-type": "application/json" });
      request.completed = true;
      res.end(JSON.stringify({ error: { message: reply.error.message } }));
    } else if (request.body.stream) {
      await streamReply(res, reply, request);
    } else {
      res.writeHead(200, { "content-type": "application/json" });
      request.completed = true;
      res.end(JSON.stringify(completion(reply.chunks.join(""))));
    }
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    enqueueReply: (reply) => {
      replies.push(reply);
    },
    answerWith: (next) => {
      answer = next;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** All text of a chat completion request, the system prompt first. */
export function promptOf({ body }: MockChatRequest): string {
  const textOf = (content: unknown): string =>
    typeof content === "string" ? content
      : Array.isArray(content) ? content.map((part: { text?: string }) => part.text ?? "").join("")
        : "";
  return (body.messages ?? []).map(({ content }) => textOf(content)).join("\n");
}

/**
 * Points the extension's AI config at the mock. Call it after
 * `resetExtensionData()`, which restores the default config.
 */
export async function pointAiConfigToMock(worker: Worker, baseUrl: string): Promise<void> {
  const aiConfig = {
    ...E2E_EXTENSION_CONFIG.aiConfig,
    // The mock only speaks the OpenAI chat completions protocol.
    provider: "custom" as const,
    apiMode: "chat" as const,
    baseUrl,
  };
  await worker.evaluate(async (config) => {
    await chrome.storage.sync.set({ aiConfig: config });
  }, aiConfig);
  // The background applies the config to the agent harness asynchronously;
  // wait until the harness sends requests to the mock.
  const deadline = Date.now() + 30_000;
  for (;;) {
    const state = await worker.evaluate(async () => ({
      synced: (await chrome.storage.sync.get("aiConfig")).aiConfig?.baseUrl as string | undefined,
      applied: (await chrome.storage.local.get("aiStatus")).aiStatus?.endpoint as string | undefined,
    }));
    if (state.applied === baseUrl) return;
    if (Date.now() > deadline) {
      // A synced address other than the mock's means the write was replaced;
      // the mock's address there means the background has not applied it yet.
      throw new Error(
        `[e2e] the agent harness did not pick up the mock endpoint ${baseUrl} ` +
          `(synced: ${String(state.synced)}, applied: ${String(state.applied)})`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function streamReply(res: http.ServerResponse, reply: MockChatReply, request: MockChatRequest): Promise<void> {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  const send = (payload: unknown) => res.write(`data: ${JSON.stringify(payload)}\n\n`);

  send(chunk({ role: "assistant", content: "" }));
  for (const text of reply.chunks) {
    await delay(reply.chunkDelayMs ?? 0);
    if (request.aborted || res.destroyed) {
      return;
    }
    send(chunk({ content: text }));
  }

  send(chunk({}, "stop"));
  send({ ...chunk({}), choices: [], usage: { prompt_tokens: 10, completion_tokens: reply.chunks.length, total_tokens: 10 + reply.chunks.length } });
  request.completed = true;
  res.end("data: [DONE]\n\n");
}

function chunk(delta: Record<string, unknown>, finishReason: string | null = null) {
  return {
    id: "chatcmpl-e2e",
    object: "chat.completion.chunk",
    created: 1,
    model: "e2e-chat-model",
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
}

function completion(content: string) {
  return {
    id: "chatcmpl-e2e",
    object: "chat.completion",
    created: 1,
    model: "e2e-chat-model",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 1, total_tokens: 11 },
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
