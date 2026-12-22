import { isValidUrl } from "@hamhome/utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderInfo, ProviderProfile } from "@pi-web-harness/protocol";
import type { AIConfig, AIEndpointSettings } from "@/types";

type Watcher = (next: unknown, previous: unknown) => void;
const state = vi.hoisted(() => ({
  items: new Map<string, unknown>(),
  watchers: new Map<string, Set<(next: unknown, previous: unknown) => void>>(),
  // A write that lands right after the next read of a key, before its reader writes.
  afterRead: new Map<string, unknown>(),
}));
const clone = <T,>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
/** Like WXT storage: change events come after the write, with the replaced value. */
async function write(key: string, value: unknown) {
  const previous = clone(state.items.get(key) ?? null);
  if (value === null) state.items.delete(key);
  else state.items.set(key, clone(value));
  const next = clone(value);
  queueMicrotask(() => state.watchers.get(key)?.forEach((watcher) => watcher(next, previous)));
}
vi.stubGlobal("storage", {
  getItem: async (key: string) => {
    const value = clone(state.items.get(key) ?? null);
    if (state.afterRead.has(key)) {
      const later = state.afterRead.get(key);
      state.afterRead.delete(key);
      await write(key, later);
    }
    return value;
  },
  setItem: write,
  removeItem: (key: string) => write(key, null),
  defineItem: (key: string, { fallback }: { fallback: unknown }) => ({
    key,
    getValue: async () => clone(state.items.get(key) ?? fallback),
    setValue: (value: unknown) => write(key, value),
  }),
  watch: (key: string, watcher: Watcher) => {
    const watchers = state.watchers.get(key) ?? new Set();
    watchers.add(watcher);
    state.watchers.set(key, watchers);
    return () => watchers.delete(watcher);
  },
});

const { applyAISettings, createAIStatusRefresher, migrateAISettings, readAIStatus } = await import("../ai-settings");

const features = { enableTranslation: false, enableSmartCategory: true, enableTagSuggestion: true };

/** Puts AI settings into extension storage, as the settings page or a sync does. */
function store(config: AIConfig, settings?: AIEndpointSettings) {
  state.items.set("sync:aiConfig", config);
  if (settings) state.items.set("sync:aiEndpoints", settings);
}

/** The provider and model commands of a harness client, kept in memory. */
function createClient(options: { failCredential?: boolean } = {}) {
  const providers = new Map<string, ProviderInfo>();
  const keys = new Map<string, string>();
  let defaultModel: { providerId: string; modelId: string } | null = null;
  const client = {
    providers: {
      list: vi.fn(async () =>
        [...providers.values()].map((provider) => ({
          ...provider,
          credential: { configured: keys.has(provider.id) },
        })),
      ),
      put: vi.fn(async (profile: ProviderProfile) => {
        if (profile.baseUrl && !isValidUrl(profile.baseUrl)) throw new Error("INVALID_PROVIDER");
        const info = { ...profile, credential: { configured: keys.has(profile.id) } };
        providers.set(profile.id, info);
        return info;
      }),
      setCredential: vi.fn(async (id: string, key: string) => {
        if (options.failCredential) throw new Error("VAULT_LOCKED");
        keys.set(id, key);
      }),
      delete: vi.fn(async (id: string) => {
        providers.delete(id);
        keys.delete(id);
      }),
      clearCredential: vi.fn(),
      test: vi.fn(),
    },
    models: {
      list: vi.fn(),
      getDefault: vi.fn(async () => defaultModel),
      setDefault: vi.fn(async (model: typeof defaultModel) => {
        defaultModel = model;
      }),
    },
  };
  return { client, providers, keys };
}

describe("migrateAISettings", () => {
  beforeEach(() => {
    state.items.clear();
    state.afterRead.clear();
  });

  it("moves every stored key into the vault and out of extension storage", async () => {
    state.items.set("sync:aiConfig", {
      provider: "anthropic",
      apiKey: " sk-active ",
      baseUrl: "https://api.anthropic.com/v1",
      model: "claude-3-5-haiku-latest",
      temperature: 0.3,
      enableTranslation: true,
    });
    state.items.set("local:aiProviderConnections", {
      openai: { apiKey: "sk-openai", baseUrl: "https://api.openai.com/v1", model: "gpt-4o" },
      ollama: { apiKey: "", baseUrl: "http://localhost:11434/v1", model: "llama3.2" },
    });
    const { client, providers, keys } = createClient();

    await migrateAISettings(client);

    expect([...providers.keys()].sort()).toEqual(["anthropic", "ollama", "openai"]);
    expect(providers.get("anthropic")).toMatchObject({
      kind: "anthropic-compatible",
      baseUrl: "https://api.anthropic.com",
    });
    expect(Object.fromEntries(keys)).toEqual({ anthropic: "sk-active", openai: "sk-openai" });
    expect(client.models.setDefault).toHaveBeenCalledWith({
      providerId: "anthropic",
      modelId: "claude-3-5-haiku-latest",
    });
    expect(state.items.get("sync:aiConfig")).toEqual({
      provider: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      model: "claude-3-5-haiku-latest",
      temperature: 0.3,
      enableTranslation: true,
    });
    expect(JSON.stringify(state.items.get("local:aiProviderConnections"))).not.toContain("sk-");
    expect(state.items.get("local:aiHarnessMigration")).toMatchObject({ version: 1 });
  });

  it("runs once", async () => {
    state.items.set("sync:aiConfig", { provider: "openai", apiKey: "sk-1", model: "gpt-4o" });
    const { client } = createClient();
    await migrateAISettings(client);
    await migrateAISettings(client);
    expect(client.providers.setCredential).toHaveBeenCalledTimes(1);
  });

  it("keeps the key where it was when the vault refuses it, and tries again next time", async () => {
    state.items.set("sync:aiConfig", { provider: "openai", apiKey: "sk-1", model: "gpt-4o" });
    const { client } = createClient({ failCredential: true });

    await expect(migrateAISettings(client)).rejects.toThrow("VAULT_LOCKED");

    expect(state.items.get("sync:aiConfig")).toMatchObject({ apiKey: "sk-1" });
    expect(state.items.has("local:aiHarnessMigration")).toBe(false);
  });

  it("does nothing for a device where AI was never set up", async () => {
    const { client } = createClient();
    await migrateAISettings(client);
    expect(client.providers.put).not.toHaveBeenCalled();
    expect(state.items.get("local:aiHarnessMigration")).toBeDefined();
  });
});

describe("applyAISettings and readAIStatus", () => {
  const deepseek: AIConfig = { ...features, provider: "deepseek", baseUrl: "", model: "deepseek-chat" };
  const local = {
    id: "ollama-k3f9ab",
    name: "Home server",
    provider: "ollama" as const,
    baseUrl: "http://localhost:11434/v1",
    model: "qwen3:4b",
    models: ["qwen3:0.6b"],
  };

  beforeEach(() => {
    state.items.clear();
    state.afterRead.clear();
  });

  it("follows a config synced from another device, without a key", async () => {
    store(deepseek);
    const { client } = createClient();

    await applyAISettings(client);

    expect(client.providers.put).toHaveBeenCalledWith(expect.objectContaining({ id: "deepseek" }));
    expect(client.models.setDefault).toHaveBeenCalledWith({ providerId: "deepseek", modelId: "deepseek-chat" });
    await expect(readAIStatus(client)).resolves.toEqual({
      configured: false,
      providerId: "deepseek",
      name: "DeepSeek",
      modelId: "deepseek-chat",
      endpoint: "https://api.deepseek.com/v1",
    });
  });

  it("does not write the profiles again when nothing changed", async () => {
    store({ ...features, provider: "ollama", baseUrl: "http://localhost:11434/v1", model: "llama3.2" });
    const { client } = createClient();
    await applyAISettings(client);
    await applyAISettings(client);

    expect(client.providers.put).toHaveBeenCalledTimes(1);
    expect(client.models.setDefault).toHaveBeenCalledTimes(1);
    await expect(readAIStatus(client)).resolves.toMatchObject({ configured: true });
  });

  it("gives every endpoint a profile and the assistant's model to the chat", async () => {
    store(deepseek, {
      endpoints: [local],
      scenarios: { assistant: { endpointId: local.id, model: "qwen3:0.6b" }, batch: { endpointId: "deepseek" } },
    });
    const { client, providers } = createClient();

    await applyAISettings(client);

    expect([...providers.keys()]).toEqual(["deepseek", local.id]);
    expect(providers.get(local.id)).toMatchObject({
      name: "Home server",
      models: [{ id: "qwen3:4b" }, { id: "qwen3:0.6b" }],
    });
    expect(client.models.setDefault).toHaveBeenCalledWith({ providerId: local.id, modelId: "qwen3:0.6b" });
    await expect(readAIStatus(client)).resolves.toMatchObject({
      configured: false,
      providerId: "deepseek",
      scenarios: {
        assistant: { configured: true, providerId: local.id, name: "Home server", modelId: "qwen3:0.6b" },
        batch: { configured: false, providerId: "deepseek", modelId: "deepseek-chat" },
      },
    });
  });

  it("deletes the profile and key of an endpoint that was deleted, and only of such", async () => {
    store(deepseek, { endpoints: [local], scenarios: {} });
    const { client, providers, keys } = createClient();
    // A connection remembered for later, which the settings do not list.
    await client.providers.put({ id: "openai", name: "OpenAI", kind: "openai-compatible", models: [] });
    await applyAISettings(client);
    await client.providers.setCredential(local.id, "sk-local");

    store(deepseek, { endpoints: [], scenarios: {} });
    await applyAISettings(client);

    expect([...providers.keys()].sort()).toEqual(["deepseek", "openai"]);
    expect(keys.has(local.id)).toBe(false);
  });

  it("does not let one endpoint with a bad address hold up the others", async () => {
    store(deepseek, {
      endpoints: [{ ...local, baseUrl: "not a url" }, { id: "groq-aaaaaa", provider: "groq" }],
      scenarios: { assistant: { endpointId: local.id } },
    });
    const { client, providers } = createClient();

    await applyAISettings(client);

    expect([...providers.keys()]).toEqual(["deepseek", "groq-aaaaaa"]);
    // The chat has no model rather than one the user did not choose for it.
    await expect(client.models.getDefault()).resolves.toBeNull();
    await expect(readAIStatus(client)).resolves.toMatchObject({ scenarios: { assistant: { configured: false } } });
  });

  it("moves a key that reaches synced storage later into the vault", async () => {
    // Written by a device still on an older HamHome, after this one migrated.
    state.items.set("sync:aiConfig", { provider: "openai", apiKey: " sk-late ", model: "gpt-4o" });
    const { client, keys } = createClient();

    await applyAISettings(client);

    expect(keys.get("openai")).toBe("sk-late");
    expect(state.items.get("sync:aiConfig")).not.toHaveProperty("apiKey");
    await expect(readAIStatus(client)).resolves.toMatchObject({ configured: true });
  });

  it("puts back a config written between reading the key and removing it", async () => {
    const legacy = { provider: "openai", apiKey: "sk-late", model: "gpt-4o" };
    state.items.set("sync:aiConfig", legacy);
    // The settings page saves a newer config just after the background reads the old one.
    const newer = { provider: "deepseek", model: "deepseek-chat" };
    state.afterRead.set("sync:aiConfig", newer);
    const { client, keys } = createClient();

    await applyAISettings(client, legacy as AIConfig);

    expect(keys.get("openai")).toBe("sk-late");
    expect(state.items.get("sync:aiConfig")).toEqual(newer);
  });

  it("drops an empty legacy key without touching the vault", async () => {
    state.items.set("sync:aiConfig", { provider: "openai", apiKey: "", model: "gpt-4o" });
    const { client } = createClient();

    await applyAISettings(client);

    expect(client.providers.setCredential).not.toHaveBeenCalled();
    expect(state.items.get("sync:aiConfig")).not.toHaveProperty("apiKey");
  });

  it("skips settings the user never saved", async () => {
    const { client } = createClient();
    await applyAISettings(client);
    expect(client.providers.put).not.toHaveBeenCalled();
    expect(client.models.setDefault).not.toHaveBeenCalled();
    await expect(readAIStatus(client)).resolves.toEqual({ configured: false });
  });
});

describe("createAIStatusRefresher", () => {
  beforeEach(() => state.items.clear());

  it("writes the newest status last when refreshes overlap", async () => {
    store({ ...features, provider: "openai", baseUrl: "", model: "gpt-4o" });
    const { client } = createClient();
    // The first read is held until the model has changed again.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const read = client.providers.list.getMockImplementation()!;
    let calls = 0;
    let reading = 0;
    let overlapped = false;
    client.providers.list.mockImplementation(async () => {
      const call = ++calls;
      overlapped ||= reading > 0;
      reading += 1;
      const providers = await read();
      if (call === 1) await held;
      reading -= 1;
      return providers;
    });
    const written: string[] = [];
    const refresh = createAIStatusRefresher(client, async (status) => {
      written.push(status.modelId ?? "none");
    });

    const first = refresh();
    await vi.waitFor(() => expect(calls).toBe(1));
    store({ ...features, provider: "openai", baseUrl: "", model: "gpt-4.1" });
    const second = refresh();
    release();
    await Promise.all([first, second]);

    expect(overlapped).toBe(false);
    expect(written.at(-1)).toBe("gpt-4.1");
    expect(client.providers.list).toHaveBeenCalledTimes(2);
  });

  it("reads again after a failed read", async () => {
    store({ ...features, provider: "openai", baseUrl: "", model: "gpt-4o" });
    const { client } = createClient();
    client.providers.list.mockRejectedValueOnce(new Error("HOST_GONE"));
    const written: boolean[] = [];
    const refresh = createAIStatusRefresher(client, async (status) => {
      written.push(status.configured);
    });

    await expect(refresh()).rejects.toThrow("HOST_GONE");
    await refresh();

    expect(written).toEqual([false]);
  });
});
