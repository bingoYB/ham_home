import { describe, expect, it } from "vitest";
import {
  providerKindFor,
  sameProfile,
  toHarnessBaseUrl,
  toProviderProfile,
} from "../provider-profiles";

describe("provider profiles", () => {
  it("picks the harness endpoint kind for each ham_home provider", () => {
    expect(providerKindFor({ provider: "openai" })).toBe("openai-compatible");
    expect(providerKindFor({ provider: "openai", apiMode: "chat" })).toBe("openai-compatible");
    expect(providerKindFor({ provider: "custom", apiMode: "responses" })).toBe("openai-responses");
    expect(providerKindFor({ provider: "anthropic" })).toBe("anthropic-compatible");
    expect(providerKindFor({ provider: "google" })).toBe("openai-compatible");
    expect(providerKindFor({ provider: "azure", apiMode: "chat" })).toBe("azure-openai");
    expect(providerKindFor({ provider: "moonshot" })).toBe("openai-compatible");
  });

  it("maps addresses the old engine used to what the harness expects", () => {
    expect(toHarnessBaseUrl("anthropic", "https://api.anthropic.com/v1/")).toBe("https://api.anthropic.com");
    expect(toHarnessBaseUrl("anthropic", "https://proxy.example.com")).toBe("https://proxy.example.com");
    expect(toHarnessBaseUrl("anthropic", "")).toBe("https://api.anthropic.com");
    expect(toHarnessBaseUrl("google", "")).toBe("https://generativelanguage.googleapis.com/v1beta/openai");
    expect(toHarnessBaseUrl("google", "https://generativelanguage.googleapis.com/v1beta/openai/")).toBe(
      "https://generativelanguage.googleapis.com/v1beta/openai",
    );
    expect(toHarnessBaseUrl("azure", "https://res.openai.azure.com/openai")).toBe(
      "https://res.openai.azure.com/openai/v1",
    );
    expect(toHarnessBaseUrl("azure", "https://res.openai.azure.com")).toBe("https://res.openai.azure.com");
    expect(toHarnessBaseUrl("openai", " https://api.openai.com/v1/ ")).toBe("https://api.openai.com/v1");
    expect(toHarnessBaseUrl("custom", "  ")).toBe("");
  });

  it("makes one profile per endpoint, with the models that can be chosen", () => {
    expect(
      toProviderProfile({
        id: "deepseek",
        provider: "deepseek",
        model: "deepseek-reasoner",
        models: ["deepseek-chat", "deepseek-reasoner"],
      }),
    ).toEqual({
      id: "deepseek",
      name: "DeepSeek",
      kind: "openai-compatible",
      baseUrl: "https://api.deepseek.com/v1",
      models: [
        { id: "deepseek-reasoner", input: ["text", "image"] },
        { id: "deepseek-chat", input: ["text", "image"] },
      ],
    });
    expect(toProviderProfile({ id: "custom", provider: "custom", model: "" })).toMatchObject({
      models: [{ id: "gpt-4o-mini" }],
    });
    expect(toProviderProfile({ id: "custom", provider: "custom", model: "m" })).not.toHaveProperty("baseUrl");
  });

  it("keeps the endpoints of one provider apart, under the user's own names", () => {
    expect(
      toProviderProfile({ id: "openai-k3f9ab", name: " Work ", provider: "openai", model: "gpt-4o" }),
    ).toMatchObject({ id: "openai-k3f9ab", name: "Work", kind: "openai-compatible" });
  });

  it("tells when a profile would change", () => {
    const profile = toProviderProfile({ id: "openai", provider: "openai", model: "gpt-4o" });
    expect(sameProfile(profile, { ...profile, models: [...profile.models].reverse() })).toBe(true);
    expect(sameProfile(profile, { ...profile, baseUrl: "https://gateway.example.com/v1" })).toBe(false);
  });
});
