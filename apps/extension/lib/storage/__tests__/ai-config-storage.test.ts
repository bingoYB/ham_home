import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  items: new Map<string, unknown>(),
  failKey: "",
}));

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
/** The keys of each write that covered several items at once. */
const joinedWrites: string[][] = [];
vi.stubGlobal("storage", {
  setItems: async (items: { item: { key: string }; value: unknown }[]) => {
    joinedWrites.push(items.map(({ item }) => item.key));
    for (const { item, value } of items) state.items.set(item.key, clone(value));
  },
  defineItem: (key: string, { fallback }: { fallback: unknown }) => ({
    key,
    getValue: async () => clone(state.items.get(key) ?? fallback),
    setValue: async (value: unknown) => {
      if (state.failKey === key) {
        state.failKey = "";
        throw new Error("storage failed");
      }
      state.items.set(key, clone(value));
    },
    watch: () => () => undefined,
  }),
});

const { configStorage } = await import("../config-storage");

describe("AI provider connection persistence", () => {
  beforeEach(() => {
    state.items.clear();
    state.failKey = "";
  });

  it("preserves a legacy custom provider when switching away and back", async () => {
    state.items.set("sync:aiConfig", {
      provider: "custom",
      baseUrl: "http://127.0.0.1:9999/v1",
      model: "custom-model",
      apiMode: "chat",
      smallModelMode: true,
      temperature: 0.1,
      enableTranslation: false,
      enableSmartCategory: true,
      enableTagSuggestion: true,
    });

    const openai = await configStorage.setAIConfig({ provider: "openai" });
    expect(openai).toMatchObject({
      provider: "openai", baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini", smallModelMode: true, temperature: 0.1,
    });
    expect(openai.apiMode).toBeUndefined();
    expect(state.items.get("local:aiProviderConnections")).toMatchObject({
      custom: { baseUrl: "http://127.0.0.1:9999/v1", model: "custom-model", apiMode: "chat" },
    });
    expect(state.items.get("sync:aiConfig")).not.toHaveProperty("aiProviderConnections");

    const restored = await configStorage.setAIConfig({ provider: "custom" });
    expect(restored).toMatchObject({
      provider: "custom", baseUrl: "http://127.0.0.1:9999/v1",
      model: "custom-model", apiMode: "chat", smallModelMode: true,
    });
  });

  it("keeps provider connections separate and preserves deliberately blank fields", async () => {
    await configStorage.setAIConfig({ baseUrl: "", model: "my-openai" });
    await configStorage.setAIConfig({ provider: "custom", baseUrl: "https://custom.test/v1", model: "custom-model" });
    expect(await configStorage.setAIConfig({ provider: "openai" })).toMatchObject({
      baseUrl: "", model: "my-openai",
    });
    expect(await configStorage.setAIConfig({ provider: "ollama" })).toMatchObject({
      baseUrl: "http://localhost:11434/v1", model: "llama3.2",
    });
    expect(await configStorage.setAIConfig({ provider: "custom" })).toMatchObject({
      baseUrl: "https://custom.test/v1", model: "custom-model",
    });
  });

  it("never stores an API key, in synced or local storage", async () => {
    await configStorage.setAIConfig({ provider: "custom", baseUrl: "https://custom.test/v1" });
    await configStorage.setAIConfig({ provider: "openai" });
    expect(JSON.stringify([...state.items.entries()])).not.toContain("apiKey");
  });

  it("serializes rapid field edits and a provider switch", async () => {
    await configStorage.setAIConfig({ provider: "custom" });
    await Promise.all([
      configStorage.setAIConfig({ baseUrl: "https://custom.test/v1" }),
      configStorage.setAIConfig({ model: "typed-model" }),
      configStorage.setAIConfig({ provider: "ollama" }),
    ]);
    expect(await configStorage.setAIConfig({ provider: "custom" })).toMatchObject({
      baseUrl: "https://custom.test/v1", model: "typed-model",
    });
  });

  it("leaves the active configuration intact when saving a provider fails and allows retry", async () => {
    await configStorage.setAIConfig({ provider: "custom", baseUrl: "https://custom.test", model: "custom-model" });
    state.failKey = "local:aiProviderConnections";
    await expect(configStorage.setAIConfig({ provider: "openai" })).rejects.toThrow("storage failed");
    expect(await configStorage.getAIConfig()).toMatchObject({ provider: "custom", model: "custom-model" });
    expect(await configStorage.setAIConfig({ provider: "openai" })).toMatchObject({ provider: "openai" });
  });

  it("clears remembered connections when AI settings are reset", async () => {
    await configStorage.setAIConfig({ provider: "custom", baseUrl: "https://custom.test", model: "custom-model" });
    await configStorage.setAIConfig({ provider: "openai" });
    await configStorage.resetAIConfig();

    expect(state.items.get("local:aiProviderConnections")).toEqual({});
    expect(await configStorage.setAIConfig({ provider: "custom" })).toMatchObject({
      baseUrl: "", model: "gpt-4o-mini",
    });
  });
});

describe("AI endpoints", () => {
  const ollama = { id: "ollama-k3f9ab", provider: "ollama" as const, baseUrl: "http://localhost:11434/v1", model: "qwen3:4b" };

  beforeEach(async () => {
    state.items.clear();
    state.failKey = "";
    joinedWrites.length = 0;
    await configStorage.setAIConfig({ provider: "openai", model: "gpt-4o", temperature: 0.7 });
  });

  it("keeps the default endpoint in the AI config and the others beside it", async () => {
    await configStorage.saveAIEndpoint(ollama);
    await configStorage.setAIScenario("batch", { endpointId: ollama.id });
    expect(state.items.get("sync:aiEndpoints")).toEqual({
      endpoints: [ollama],
      scenarios: { batch: { endpointId: ollama.id } },
    });
    expect(state.items.get("sync:aiConfig")).toMatchObject({ provider: "openai", model: "gpt-4o" });

    await configStorage.saveAIEndpoint({ id: "openai", provider: "openai", model: "gpt-4.1", models: ["gpt-4o"] });
    expect(await configStorage.getAIConfig()).toMatchObject({
      provider: "openai", model: "gpt-4.1", temperature: 0.7, endpoint: { id: "openai", models: ["gpt-4o"] },
    });
  });

  it("changes the default endpoint in one write", async () => {
    await configStorage.saveAIEndpoint(ollama);
    await configStorage.setDefaultAIEndpoint(ollama.id);
    expect(joinedWrites).toEqual([["sync:aiConfig", "sync:aiEndpoints"]]);
    expect(await configStorage.getAIConfig()).toMatchObject({
      provider: "ollama", model: "qwen3:4b", temperature: 0.7, endpoint: { id: ollama.id },
    });
    expect((await configStorage.getAIEndpoints()).endpoints).toMatchObject([{ id: "openai", model: "gpt-4o" }]);
  });

  it("deletes an endpoint with the choices that named it, but never the default one", async () => {
    await configStorage.saveAIEndpoint(ollama);
    await configStorage.setAIScenario("batch", { endpointId: ollama.id });
    await configStorage.deleteAIEndpoint("openai");
    expect(await configStorage.getAIConfig()).toMatchObject({ provider: "openai" });
    await configStorage.deleteAIEndpoint(ollama.id);
    expect(await configStorage.getAIEndpoints()).toEqual({ endpoints: [], scenarios: {} });
  });

  it("does not lose an edit made while another one is being saved", async () => {
    await Promise.all([
      configStorage.saveAIEndpoint(ollama),
      configStorage.setAIScenario("batch", { endpointId: ollama.id }),
      configStorage.setAIConfig({ model: "gpt-4.1" }),
    ]);
    expect(await configStorage.getAIEndpoints()).toEqual({
      endpoints: [ollama],
      scenarios: { batch: { endpointId: ollama.id } },
    });
    expect(await configStorage.getAIConfig()).toMatchObject({ model: "gpt-4.1" });
  });

  it("clears every endpoint when AI settings are reset", async () => {
    await configStorage.saveAIEndpoint(ollama);
    await configStorage.resetAIConfig();
    expect(await configStorage.getAIEndpoints()).toEqual({ endpoints: [], scenarios: {} });
  });
});
