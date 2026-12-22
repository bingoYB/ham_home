import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@pi-web-harness/client";
import { createProviderRegistry } from "@pi-web-harness/model-pi-ai";
import { openAICompatible } from "@pi-web-harness/model-pi-ai/openai-compatible";
import { createRuntimeHost, type TaskDefinition } from "@pi-web-harness/runtime-host";
import type { AIConfig, AIEndpointSettings } from "@/types";

const stored = vi.hoisted(() => ({ value: null as { config: AIConfig; settings: AIEndpointSettings } | null }));
vi.mock("../ai-settings", () => ({ readAISettings: async () => stored.value }));

const { createTaskModels } = await import("../task-models");

const config: AIConfig = {
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o",
  enableTranslation: false,
  enableSmartCategory: true,
  enableTagSuggestion: true,
};
const endpoint = {
  id: "zhipu-k3f9ab",
  provider: "zhipu" as const,
  baseUrl: "https://open.bigmodel.cn/api/paas/v4",
  model: "glm-4.7",
};
const settings: AIEndpointSettings = {
  endpoints: [endpoint],
  scenarios: { batch: { endpointId: endpoint.id } },
};

/** A task that serves several scenarios, and one that belongs to none. */
const analyze: TaskDefinition<{ scenario?: string }, string> = {
  name: "analyzeBookmark",
  prepare: () => ({ prompt: "Classify this page", temperature: 0.3 }),
};
const generate: TaskDefinition<object, string> = {
  name: "generateCategories",
  prepare: () => ({ prompt: "Make categories" }),
};
const extract: TaskDefinition<{ scenario?: string }, string> = {
  name: "analyzeBookmarkField",
  prepare: () => ({ prompt: "Name one keyword", maxTokens: 96 }),
};

interface SentRequest {
  url: string;
  body: Record<string, unknown>;
}

function reply(text: string): Response {
  const chunk = { id: "1", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: "stop" }] };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });
}

describe("createTaskModels", () => {
  const sent: SentRequest[] = [];
  let answer: (request: SentRequest) => Response;
  const sync = { settled: vi.fn(async () => undefined), apply: vi.fn(async () => undefined) };

  function start() {
    const taskModels = createTaskModels(sync);
    const host = createRuntimeHost({
      models: taskModels.wrap(createProviderRegistry({ kinds: [openAICompatible] })),
      tasks: taskModels.route([analyze, generate, extract] as TaskDefinition[]),
    });
    return createClient(host);
  }

  async function addProviders(client: ReturnType<typeof start>) {
    await client.providers.put({ id: "openai", name: "OpenAI", kind: "openai-compatible", baseUrl: config.baseUrl, models: [{ id: "gpt-4o" }] });
    await client.providers.put({ id: endpoint.id, name: "Zhipu", kind: "openai-compatible", baseUrl: endpoint.baseUrl, models: [{ id: "glm-4.7" }, { id: "glm-old" }] });
    await client.providers.setCredential("openai", "sk-openai");
    await client.providers.setCredential(endpoint.id, "sk-zhipu");
  }

  beforeEach(() => {
    sent.length = 0;
    answer = () => reply("done");
    stored.value = { config, settings };
    sync.settled.mockClear();
    sync.apply.mockClear();
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = { url: String(input instanceof Request ? input.url : input), body: JSON.parse(String(init?.body)) };
      sent.push(request);
      return answer(request);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("runs a task on the endpoint its scenario is set to, without thinking first", async () => {
    const client = start();
    await addProviders(client);

    await client.tasks.run(analyze, { scenario: "batch" });

    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe("https://open.bigmodel.cn/api/paas/v4/chat/completions");
    expect(sent[0]!.body).toMatchObject({ model: "glm-4.7", temperature: 0.3, thinking: { type: "disabled" } });
    expect(sync.settled).toHaveBeenCalled();
  });

  it("runs the others on the default endpoint, whatever the chat's default model is", async () => {
    const client = start();
    await addProviders(client);
    await client.models.setDefault({ providerId: endpoint.id, modelId: "glm-4.7" });

    await client.tasks.run(analyze, { scenario: "save" });
    await client.tasks.run(generate, {});

    expect(sent.map(({ body }) => body.model)).toEqual(["gpt-4o", "gpt-4o"]);
  });

  it("sends a task's own limit on the answer in the way the server understands", async () => {
    const own = { ...endpoint, id: "ollama-a1b2c3", provider: "ollama" as const, baseUrl: "http://localhost:11434/v1", model: "qwen" };
    stored.value = { config, settings: { endpoints: [own], scenarios: { batch: { endpointId: own.id } } } };
    const client = start();
    await addProviders(client);
    await client.providers.put({ id: own.id, name: "Ollama", kind: "openai-compatible", baseUrl: own.baseUrl, models: [{ id: "qwen" }] });
    await client.providers.setCredential(own.id, "none");

    await client.tasks.run(extract, { scenario: "batch" });
    await client.tasks.run(extract, { scenario: "save" });
    await client.tasks.run(analyze, { scenario: "batch" });

    expect(sent.map(({ body }) => [body.model, body.max_tokens, body.max_completion_tokens])).toEqual([
      ["qwen", 96, undefined],
      ["gpt-4o", undefined, 96],
      // Nothing changes for a task without a limit of its own.
      ["qwen", undefined, 4096],
    ]);
  });

  it("applies the settings first when the harness does not know the endpoint yet", async () => {
    const client = start();
    sync.apply.mockImplementationOnce(async () => {
      await addProviders(client);
      return undefined;
    });

    await client.tasks.run(analyze, { scenario: "batch" });

    expect(sync.apply).toHaveBeenCalledTimes(1);
    expect(sent.map(({ body }) => body.model)).toEqual(["glm-4.7"]);
  });

  it("sends a request again when the provider is busy", async () => {
    const client = start();
    await addProviders(client);
    answer = () => (sent.length === 1 ? new Response("busy", { status: 429, headers: { "retry-after-ms": "1" } }) : reply("done"));

    const { output } = await client.tasks.run(analyze, { scenario: "batch" });

    expect(output).toBe("done");
    expect(sent).toHaveLength(2);
  });

  it("offers the chat the models of the settings, at the endpoints that can answer here", async () => {
    const client = start();
    await addProviders(client);
    await client.providers.put({ id: "groq", name: "Remembered", kind: "openai-compatible", baseUrl: "https://api.groq.com/openai/v1", models: [{ id: "llama" }] });
    const listed = async () => (await client.models.list()).map((model) => `${model.providerId}/${model.id}`);

    expect(await listed()).toEqual(["openai/gpt-4o", "zhipu-k3f9ab/glm-4.7"]);

    await client.providers.clearCredential("openai");
    expect(await listed()).toEqual(["zhipu-k3f9ab/glm-4.7"]);
  });
});
