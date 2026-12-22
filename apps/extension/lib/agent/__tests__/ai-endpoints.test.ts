import { describe, expect, it } from "vitest";
import type { AIConfig, AIEndpoint, AIEndpointSettings } from "@/types";
import {
  assignScenario,
  createEndpoint,
  createEndpointId,
  endpointNeedsKey,
  endpointProvider,
  getDefaultEndpoint,
  getEndpointHost,
  getEndpointModels,
  isLocalEndpoint,
  listEndpoints,
  patchEndpoint,
  promoteEndpoint,
  putEndpoint,
  removeEndpoint,
  resolveScenarioModel,
  switchDefaultProvider,
  type AIEndpointState,
} from "../ai-endpoints";

const flags = { enableTranslation: false, enableSmartCategory: true, enableTagSuggestion: true };
const openai: AIConfig = {
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o",
  temperature: 0.3,
  ...flags,
};
const ollama: AIEndpoint = {
  id: "ollama-k3f9ab",
  provider: "ollama",
  baseUrl: "http://localhost:11434/v1",
  model: "qwen3:4b",
};
const gateway: AIEndpoint = {
  id: "custom-aaaaaa",
  name: "Gateway",
  provider: "custom",
  baseUrl: "https://gateway.test/v1",
  model: "big",
  models: ["small", "tiny"],
  smallModelMode: true,
};
const none: AIEndpointSettings = { endpoints: [], scenarios: {} };
const state = (overrides: Partial<AIEndpointState> = {}): AIEndpointState => ({
  config: openai,
  settings: none,
  connections: {},
  ...overrides,
});

describe("endpoint ids", () => {
  it("carry the provider and never repeat a taken one", () => {
    const id = createEndpointId("siliconflow", ["siliconflow"]);
    expect(id).toMatch(/^siliconflow-[0-9a-z]{6}$/);
    expect(endpointProvider(id)).toBe("siliconflow");
    expect(endpointProvider("openai")).toBe("openai");
    expect(endpointProvider("constructor")).toBeUndefined();
    expect(endpointProvider("")).toBeUndefined();
  });
});

describe("a new endpoint", () => {
  it("starts with the provider's preset address and model", () => {
    expect(createEndpoint("ollama", { name: "Home server" })).toEqual({
      id: expect.stringMatching(/^ollama-/),
      name: "Home server",
      provider: "ollama",
      baseUrl: "http://localhost:11434/v1",
      model: "llama3.2",
    });
    expect(createEndpoint("custom")).not.toHaveProperty("name");
  });

  it("needs a key unless its provider runs without one", () => {
    expect(endpointNeedsKey("ollama")).toBe(false);
    expect(endpointNeedsKey("ollama-k3f9ab")).toBe(false);
    expect(endpointNeedsKey("openai-k3f9ab")).toBe(true);
    expect(endpointNeedsKey("someone-else")).toBe(true);
  });
});

describe("the default endpoint", () => {
  it("is the provider itself for a config from before endpoints existed", () => {
    expect(getDefaultEndpoint(openai)).toEqual({
      id: "openai",
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o",
    });
  });

  it("ignores an identity left behind by an older HamHome that changed the provider", () => {
    const stale: AIConfig = { ...openai, endpoint: { id: "custom-aaaaaa", name: "Gateway", models: ["small"] } };
    expect(getDefaultEndpoint(stale)).toEqual(getDefaultEndpoint(openai));
  });

  it("comes first, and wins over a listed endpoint with the same id", () => {
    const listed: AIEndpoint = { id: "openai", provider: "openai", model: "old" };
    expect(listEndpoints(openai, { endpoints: [listed, ollama], scenarios: {} }).map((item) => [item.id, item.model]))
      .toEqual([["openai", "gpt-4o"], ["ollama-k3f9ab", "qwen3:4b"]]);
  });

  it("skips endpoints of a provider this version does not know", () => {
    const future = { id: "nextai-abcdef", provider: "nextai", model: "m" } as unknown as AIEndpoint;
    expect(listEndpoints(openai, { endpoints: [future, ollama], scenarios: {} }).map((item) => item.id))
      .toEqual(["openai", ollama.id]);
  });

  it("is shown by its host, or by what was typed when that is no address", () => {
    expect(getEndpointHost({ provider: "openai", baseUrl: "https://gateway.test:8443/v1" })).toBe("gateway.test:8443");
    expect(getEndpointHost({ provider: "ollama", baseUrl: " " })).toBe("localhost:11434");
    expect(getEndpointHost({ provider: "custom", baseUrl: "gateway" })).toBe("gateway");
  });

  it("offers its own model first and each model once", () => {
    expect(getEndpointModels({ ...gateway, models: ["small", " small ", "", "big"] })).toEqual(["big", "small"]);
    expect(getEndpointModels({ id: "deepseek", provider: "deepseek", model: " " })).toEqual(["deepseek-chat"]);
  });
});

describe("resolveScenarioModel", () => {
  const settings: AIEndpointSettings = {
    endpoints: [ollama, gateway],
    scenarios: {
      batch: { endpointId: ollama.id },
      save: { endpointId: gateway.id, model: "small" },
      vision: { endpointId: gateway.id, model: "removed" },
      tabs: { endpointId: "openai-gone00" },
      assistant: { endpointId: "openai" },
    },
  };
  const pick = (scenario?: Parameters<typeof resolveScenarioModel>[0]) => {
    const { endpoint, model } = resolveScenarioModel(scenario, openai, settings);
    return [endpoint.id, model];
  };

  it("uses the chosen endpoint and model", () => {
    expect(pick("batch")).toEqual([ollama.id, "qwen3:4b"]);
    expect(pick("save")).toEqual([gateway.id, "small"]);
  });

  it("follows the endpoint's own model when the chosen one is gone", () => {
    expect(pick("vision")).toEqual([gateway.id, "big"]);
  });

  it("uses the default endpoint without a choice, or when the chosen endpoint is gone", () => {
    expect(pick("tabs")).toEqual(["openai", "gpt-4o"]);
    expect(pick(undefined)).toEqual(["openai", "gpt-4o"]);
    expect(pick("assistant")).toEqual(["openai", "gpt-4o"]);
  });
});

describe("editing endpoints", () => {
  it("adds, updates and deletes one, and drops the choices that named it", () => {
    const added = putEndpoint(state(), ollama);
    expect(added.settings.endpoints).toEqual([ollama]);
    const renamed = putEndpoint(added, { ...ollama, name: "Local" });
    expect(renamed.settings.endpoints).toEqual([{ ...ollama, name: "Local" }]);

    const assigned = {
      ...renamed,
      settings: assignScenario(
        assignScenario(renamed.settings, "batch", { endpointId: ollama.id }),
        "save",
        { endpointId: "openai" },
      ),
    };
    expect(removeEndpoint(assigned, ollama.id).settings).toEqual({
      endpoints: [],
      scenarios: { save: { endpointId: "openai" } },
    });
    expect(assignScenario(assigned.settings, "batch", null).scenarios).toEqual({ save: { endpointId: "openai" } });
  });

  it("writes the default endpoint into the AI config and keeps the other settings", () => {
    const next = putEndpoint(state(), { ...getDefaultEndpoint(openai), name: "Work", models: ["gpt-4o-mini"] });
    expect(next.settings).toBe(none);
    expect(next.config).toMatchObject({
      provider: "openai",
      model: "gpt-4o",
      temperature: 0.3,
      endpoint: { id: "openai", name: "Work", models: ["gpt-4o-mini"] },
    });
  });

  it("changes single fields of the default endpoint or a listed one, and never revives a deleted one", () => {
    const before = state({ settings: { endpoints: [ollama], scenarios: {} } });
    expect(getDefaultEndpoint(patchEndpoint(before, "openai", { model: "gpt-4.1" }).config)).toEqual({
      ...getDefaultEndpoint(openai),
      model: "gpt-4.1",
    });
    expect(patchEndpoint(before, ollama.id, { smallModelMode: true }).settings.endpoints).toEqual([
      { ...ollama, smallModelMode: true },
    ]);
    expect(patchEndpoint(before, "groq-aaaaaa", { model: "llama" })).toBe(before);
  });

  it("does not delete the default endpoint", () => {
    const before = state({ settings: { endpoints: [ollama], scenarios: {} } });
    expect(removeEndpoint(before, "openai")).toBe(before);
  });

  it("forgets the remembered connection of a deleted endpoint", () => {
    const deepseek: AIEndpoint = { id: "deepseek", provider: "deepseek", model: "deepseek-chat" };
    const next = removeEndpoint(
      state({
        settings: { endpoints: [deepseek], scenarios: {} },
        connections: { deepseek: { baseUrl: "", model: "deepseek-chat" }, zhipu: { baseUrl: "", model: "glm" } },
      }),
      "deepseek",
    );
    expect(Object.keys(next.connections)).toEqual(["zhipu"]);
  });

  it("trades places with the old default when a listed endpoint is promoted", () => {
    const before = state({
      settings: { endpoints: [ollama, gateway], scenarios: { assistant: { endpointId: "openai" } } },
    });
    const promoted = promoteEndpoint(before, gateway.id);
    expect(getDefaultEndpoint(promoted.config)).toEqual(gateway);
    expect(promoted.config.temperature).toBe(0.3);
    expect(promoted.settings.endpoints.map((item) => item.id)).toEqual([ollama.id, "openai"]);
    expect(promoted.settings.scenarios).toEqual({ assistant: { endpointId: "openai" } });

    // A copy of the old default, left by an older HamHome, does not end up twice in the list.
    const stale = promoteEndpoint(
      { ...before, settings: { ...before.settings, endpoints: [{ id: "openai", provider: "openai" }, gateway] } },
      gateway.id,
    );
    expect(stale.settings.endpoints).toEqual([getDefaultEndpoint(openai)]);

    const back = promoteEndpoint(promoted, "openai");
    expect(getDefaultEndpoint(back.config)).toEqual(getDefaultEndpoint(openai));
    expect(back.settings.endpoints).toEqual([ollama, gateway]);
  });
});

describe("switchDefaultProvider", () => {
  it("remembers the only endpoint's connection and restores it", () => {
    const away = switchDefaultProvider(state(), "ollama");
    expect(away.config).toMatchObject({ provider: "ollama", baseUrl: "http://localhost:11434/v1", model: "llama3.2" });
    expect(away.settings).toBe(none);
    expect(away.connections.openai).toMatchObject({ model: "gpt-4o" });

    const back = switchDefaultProvider(away, "openai");
    expect(getDefaultEndpoint(back.config)).toEqual(getDefaultEndpoint(openai));
  });

  it("promotes a listed endpoint of that provider instead of starting an empty one", () => {
    const next = switchDefaultProvider(state({ settings: { endpoints: [ollama], scenarios: {} } }), "ollama");
    expect(getDefaultEndpoint(next.config)).toEqual(ollama);
    expect(next.settings.endpoints.map((item) => item.id)).toEqual(["openai"]);
  });

  it.each([
    ["one of several", state({ settings: { endpoints: [gateway], scenarios: {} } })],
    ["named", state({ config: { ...openai, endpoint: { id: "openai", name: "Work" } } })],
    ["chosen for a scenario", state({ settings: { endpoints: [], scenarios: { batch: { endpointId: "openai" } } } })],
  ])("keeps the old default in the list when it is %s", (_case, before) => {
    const next = switchDefaultProvider(before, "deepseek");
    expect(getDefaultEndpoint(next.config)).toMatchObject({ id: "deepseek", model: "deepseek-chat" });
    expect(next.settings.endpoints.map((item) => item.id)).toContain("openai");
    expect(next.settings.scenarios).toEqual(before.settings.scenarios);
    expect(next.connections).toEqual({});
  });
});

describe("isLocalEndpoint", () => {
  it.each([
    "http://localhost:11434/v1", "http://127.0.0.1:8080/v1", "http://[::1]:1234/v1", "http://192.168.1.5/v1",
    "http://10.0.0.2:8000/v1", "http://0.0.0.0:11434/v1", "http://172.16.0.9/v1", "http://macmini.local:11434/v1",
  ])("%s is on this computer or in the local network", (baseUrl) => {
    expect(isLocalEndpoint({ provider: "custom", baseUrl })).toBe(true);
  });

  it.each([
    "https://api.openai.com/v1", "https://localhost.example.com/v1", "https://10.example.com/v1", "http://172.32.0.1/v1", "https://api.local.dev/v1", "https://100.24.3.9/v1",
  ])("%s is not", (baseUrl) => {
    expect(isLocalEndpoint({ provider: "custom", baseUrl })).toBe(false);
  });

  it("uses the provider's own address when none is set", () => {
    expect(isLocalEndpoint({ provider: "ollama" })).toBe(true);
    expect(isLocalEndpoint({ provider: "openai" })).toBe(false);
  });
});
