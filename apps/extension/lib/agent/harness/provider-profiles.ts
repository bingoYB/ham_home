import type { ModelProfile, ProviderKind, ProviderProfile } from "@pi-web-harness/protocol";
import type { AIEndpoint, AIProvider } from "@/types";
import { getEndpointModels } from "../ai-endpoints";
import { getDefaultBaseUrl } from "../provider-config";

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
export function providerKindFor(endpoint: Pick<AIEndpoint, "provider" | "apiMode">): ProviderKind {
  switch (endpoint.provider) {
    case "anthropic":
      return "anthropic-compatible";
    case "azure":
      return "azure-openai";
    case "google":
      return "openai-compatible";
    default:
      return endpoint.apiMode === "responses" ? "openai-responses" : "openai-compatible";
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

/** The name an endpoint is shown with: the user's own, or its provider's. */
export function getEndpointName(endpoint: Pick<AIEndpoint, "name" | "provider">): string {
  return endpoint.name?.trim() || (PROVIDER_NAMES[endpoint.provider] ?? endpoint.provider);
}

/**
 * The harness provider profile of an endpoint. The profile id is the
 * endpoint's, so each endpoint keeps a key of its own in the harness vault. It
 * lists the models HamHome lets a feature or the chat choose, and no others.
 *
 * Example:
 * ```ts
 * toProviderProfile({ id: "deepseek", provider: "deepseek", model: "deepseek-chat" });
 * // { id: "deepseek", name: "DeepSeek", kind: "openai-compatible", baseUrl: "https://api.deepseek.com/v1", models: [{ id: "deepseek-chat", input: ["text", "image"] }] }
 * ```
 */
export function toProviderProfile(endpoint: AIEndpoint): ProviderProfile {
  const baseUrl = toHarnessBaseUrl(endpoint.provider, endpoint.baseUrl);
  return {
    id: endpoint.id,
    name: getEndpointName(endpoint),
    kind: providerKindFor(endpoint),
    ...(baseUrl ? { baseUrl } : {}),
    models: getEndpointModels(endpoint).map((id) => ({ id, input: MODEL_INPUT })),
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
