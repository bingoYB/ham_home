import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderInfo, ProviderProfile } from "@pi-web-harness/protocol";
import type { AIConfig } from "@/types";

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
  watch: (key: string, watcher: Watcher) => {
    const watchers = state.watchers.get(key) ?? new Set();
    watchers.add(watcher);
    state.watchers.set(key, watchers);
    return () => watchers.delete(watcher);
  },
});

const { applyAIConfig, createAIStatusRefresher, migrateAISettings, readAIStatus } = await import("../ai-settings");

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
        const info = { ...profile, credential: { configured: keys.has(profile.id) } };
        providers.set(profile.id, info);
        return info;
      }),
      setCredential: vi.fn(async (id: string, key: string) => {
        if (options.failCredential) throw new Error("VAULT_LOCKED");
        keys.set(id, key);
      }),
      delete: vi.fn(),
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

describe("applyAIConfig and readAIStatus", () => {
  beforeEach(() => {
    state.items.clear();
    state.afterRead.clear();
  });

  it("follows a config synced from another device, without a key", async () => {
    const { client } = createClient();

    await applyAIConfig(client, {
      provider: "deepseek",
      baseUrl: "",
      model: "deepseek-chat",
      enableTranslation: false,
      enableSmartCategory: true,
      enableTagSuggestion: true,
    });

    expect(client.providers.put).toHaveBeenCalledWith(expect.objectContaining({ id: "deepseek" }));
    expect(client.models.setDefault).toHaveBeenCalledWith({ providerId: "deepseek", modelId: "deepseek-chat" });
    await expect(readAIStatus(client)).resolves.toEqual({
      configured: false,
      providerId: "deepseek",
      modelId: "deepseek-chat",
      endpoint: "https://api.deepseek.com/v1",
    });
  });

  it("does not write the profile again when nothing changed", async () => {
    const { client } = createClient();
    const config = {
      provider: "ollama" as const,
      baseUrl: "http://localhost:11434/v1",
      model: "llama3.2",
      enableTranslation: false,
      enableSmartCategory: true,
      enableTagSuggestion: true,
    };
    await applyAIConfig(client, config);
    await applyAIConfig(client, config);

    expect(client.providers.put).toHaveBeenCalledTimes(1);
    expect(client.models.setDefault).toHaveBeenCalledTimes(1);
    await expect(readAIStatus(client)).resolves.toMatchObject({ configured: true });
  });

  it("moves a key that reaches synced storage later into the vault", async () => {
    // Written by a device still on an older HamHome, after this one migrated.
    state.items.set("sync:aiConfig", { provider: "openai", apiKey: " sk-late ", model: "gpt-4o" });
    const { client, keys } = createClient();

    await applyAIConfig(client);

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

    await applyAIConfig(client, legacy as AIConfig);

    expect(keys.get("openai")).toBe("sk-late");
    expect(state.items.get("sync:aiConfig")).toEqual(newer);
  });

  it("drops an empty legacy key without touching the vault", async () => {
    state.items.set("sync:aiConfig", { provider: "openai", apiKey: "", model: "gpt-4o" });
    const { client } = createClient();

    await applyAIConfig(client);

    expect(client.providers.setCredential).not.toHaveBeenCalled();
    expect(state.items.get("sync:aiConfig")).not.toHaveProperty("apiKey");
  });

  it("skips a config the user never saved", async () => {
    const { client } = createClient();
    await applyAIConfig(client);
    expect(client.providers.list).not.toHaveBeenCalled();
    await expect(readAIStatus(client)).resolves.toEqual({ configured: false });
  });
});

describe("createAIStatusRefresher", () => {
  it("writes the newest status last when refreshes overlap", async () => {
    const { client } = createClient();
    await client.models.setDefault({ providerId: "openai", modelId: "gpt-4o" });
    // The first read is held until the default model has changed again.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const read = client.models.getDefault.getMockImplementation()!;
    let calls = 0;
    let reading = 0;
    let overlapped = false;
    client.models.getDefault.mockImplementation(async () => {
      const call = ++calls;
      overlapped ||= reading > 0;
      reading += 1;
      const model = await read();
      if (call === 1) await held;
      reading -= 1;
      return model;
    });
    const written: string[] = [];
    const refresh = createAIStatusRefresher(client, async (status) => {
      written.push(status.modelId ?? "none");
    });

    const first = refresh();
    await client.models.setDefault({ providerId: "openai", modelId: "gpt-4.1" });
    const second = refresh();
    release();
    await Promise.all([first, second]);

    expect(overlapped).toBe(false);
    expect(written.at(-1)).toBe("gpt-4.1");
    expect(client.models.getDefault).toHaveBeenCalledTimes(2);
  });

  it("reads again after a failed read", async () => {
    const { client } = createClient();
    client.models.getDefault.mockRejectedValueOnce(new Error("HOST_GONE"));
    const written: boolean[] = [];
    const refresh = createAIStatusRefresher(client, async (status) => {
      written.push(status.configured);
    });

    await expect(refresh()).rejects.toThrow("HOST_GONE");
    await refresh();

    expect(written).toEqual([false]);
  });
});
