import type { ModelProfile, ProviderKind, ProviderProfile } from "@pi-web-harness/protocol";
import type { AIConfig, AIProvider } from "@/types";
import { getDefaultBaseUrl, getDefaultModel, requiresApiKey } from "../provider-config";

/** The provider fields of the synced AI config that make a harness profile. */
export type ProviderSettings = Pick<AIConfig, "provider" | "baseUrl" | "model" | "apiMode">;

const PROVIDER_NAMES: Record<AIProvider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google Gemini",
  azure: "Azure OpenAI",
  deepseek: "DeepSeek",
  groq: "Groq",
  mistral: "Mistral",
  moonshot: "Moonshot",
  zhipu: "Zhipu",
  hunyuan: "Hunyuan",
  nvidia: "NVIDIA",
  siliconflow: "SiliconFlow",
  ollama: "Ollama",
  custom: "Custom",
};

/**
 * ham_home never knew which models read images: the old engine sent clipped
 * images to any model and let the provider refuse. Declaring image input keeps
 * that behaviour (pi-ai would otherwise replace the image with a placeholder).
 */
const MODEL_INPUT: ModelProfile["input"] = ["text", "image"];

function trimUrl(url: string | undefined): string {
  return (url ?? "").trim().replace(/\/+$/, "");
}

function hasPath(url: string): boolean {
  try {
    return new URL(url).pathname.replace(/\/+$/, "") !== "";
  } catch {
    return false;
  }
}

/**
 * The harness endpoint kind for a ham_home provider.
 *
 * Example:
 * ```ts
 * providerKindFor({ provider: "anthropic" }); // "anthropic-compatible"
 * providerKindFor({ provider: "openai", apiMode: "responses" }); // "openai-responses"
 * ```
 */
export function providerKindFor(settings: Pick<ProviderSettings, "provider" | "apiMode">): ProviderKind {
  switch (settings.provider) {
    case "anthropic":
      return "anthropic-compatible";
    case "azure":
      return "azure-openai";
    case "google":
      return "openai-compatible";
    default:
      return settings.apiMode === "responses" ? "openai-responses" : "openai-compatible";
  }
}

/**
 * Turn a base URL the old engine (Vercel AI SDK) used into the address the
 * harness endpoint kind expects:
 * - Anthropic: the SDK wanted `…/v1`, the harness appends it itself.
 * - Google: the native Gemini API becomes its OpenAI-compatible endpoint.
 * - Azure: the SDK appended `/v1` to any base URL; the harness takes a bare
 *   resource origin (and adds `/openai/v1`) or a full address as it is.
 *
 * Example:
 * ```ts
 * toHarnessBaseUrl("anthropic", "https://api.anthropic.com/v1"); // "https://api.anthropic.com"
 * toHarnessBaseUrl("google", "https://generativelanguage.googleapis.com/v1beta"); // "…/v1beta/openai"
 * toHarnessBaseUrl("azure", "https://res.openai.azure.com/openai"); // "https://res.openai.azure.com/openai/v1"
 * ```
 */
export function toHarnessBaseUrl(provider: AIProvider, baseUrl?: string): string {
  const url = trimUrl(baseUrl) || trimUrl(getDefaultBaseUrl(provider));
  if (!url) return "";

  switch (provider) {
    case "anthropic":
      return url.replace(/\/v1$/, "");
    case "google":
      return url.endsWith("/openai") ? url : `${url}/openai`;
    case "azure":
      return !hasPath(url) || url.endsWith("/v1") ? url : `${url}/v1`;
    default:
      return url;
  }
}

/**
 * The harness provider profile for the synced AI settings. The profile id is
 * ham_home's provider id, so each provider keeps its own key in the harness
 * vault. Models the profile already has are kept, and the selected one is
 * added.
 *
 * Example:
 * ```ts
 * toProviderProfile({ provider: "deepseek", model: "deepseek-chat" });
 * // { id: "deepseek", name: "DeepSeek", kind: "openai-compatible", baseUrl: "https://api.deepseek.com/v1", models: [{ id: "deepseek-chat", input: ["text", "image"] }] }
 * ```
 */
export function toProviderProfile(
  settings: ProviderSettings,
  existing?: Pick<ProviderProfile, "models"> | null,
): ProviderProfile {
  const model = settings.model?.trim() || getDefaultModel(settings.provider);
  const models = [...(existing?.models ?? [])];
  if (!models.some((item) => item.id === model)) {
    models.push({ id: model, input: MODEL_INPUT });
  }
  const baseUrl = toHarnessBaseUrl(settings.provider, settings.baseUrl);
  return {
    id: settings.provider,
    name: PROVIDER_NAMES[settings.provider] ?? settings.provider,
    kind: providerKindFor(settings),
    ...(baseUrl ? { baseUrl } : {}),
    models,
  };
}

/** Whether two profiles would make the same requests (model order aside). */
export function sameProfile(a: ProviderProfile, b: ProviderProfile): boolean {
  const ids = (profile: ProviderProfile) => profile.models.map((model) => model.id).sort().join("\n");
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    (a.baseUrl ?? "") === (b.baseUrl ?? "") &&
    a.name === b.name &&
    ids(a) === ids(b)
  );
}

/** Whether a provider can answer without a key (Ollama on this machine). */
export function providerNeedsKey(provider: string): boolean {
  return provider in PROVIDER_NAMES ? requiresApiKey(provider as AIProvider) : true;
}
