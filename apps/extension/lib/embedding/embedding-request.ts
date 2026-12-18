/**
 * Embedding requests over fetch, one per provider family. Embeddings stay in
 * ham_home (the agent harness has no embedding API).
 */
import type { AIProvider } from "@/types";

export interface EmbeddingRequestConfig {
  provider: AIProvider;
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** Output size; only sent when the model accepts a custom size. */
  dimensions?: number;
}

/** An HTTP failure, with the status and the server's Retry-After seconds. */
export class EmbeddingHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "EmbeddingHttpError";
  }
}

/** Providers whose embedding endpoint takes an output size. */
export const EMBEDDING_DIMENSION_PROVIDERS: ReadonlySet<AIProvider> = new Set<AIProvider>([
  "openai",
  "azure",
  "google",
  "moonshot",
  "zhipu",
  "hunyuan",
  "nvidia",
  "siliconflow",
  "ollama",
  "custom",
]);

function trimUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds));
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, Math.round((date - Date.now()) / 1000));
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } | string; message?: string };
    const message = typeof body.error === "string" ? body.error : body.error?.message || body.message;
    if (message) return message;
  } catch {
    // Not JSON: fall back to the status text.
  }
  return response.statusText || `Request failed (${response.status})`;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
    throw new EmbeddingHttpError(`HTTP ${response.status}: ${await readError(response)}`, response.status, retryAfter);
  }
  return response.json();
}

function toVectors(values: unknown, count: number): number[][] {
  if (!Array.isArray(values) || values.length !== count) {
    throw new Error("Embedding service returned an unexpected number of vectors.");
  }
  return values.map((value) => {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "number")) {
      throw new Error("Embedding service returned a vector that is not a list of numbers.");
    }
    return value as number[];
  });
}

/** OpenAI-style `/embeddings`: OpenAI, Mistral, SiliconFlow, Ollama, custom gateways... */
async function embedOpenAIStyle(config: EmbeddingRequestConfig, input: string[], signal?: AbortSignal): Promise<number[][]> {
  const azure = config.provider === "azure";
  const url = azure
    ? `${trimUrl(config.baseUrl)}/v1/embeddings?api-version=v1`
    : `${trimUrl(config.baseUrl)}/embeddings`;
  const headers: Record<string, string> = {};
  if (config.apiKey) {
    if (azure) headers["api-key"] = config.apiKey;
    else headers.Authorization = `Bearer ${config.apiKey}`;
  }
  const body = (await postJson(
    url,
    headers,
    {
      model: config.model,
      input,
      encoding_format: "float",
      ...(config.dimensions ? { dimensions: config.dimensions } : {}),
    },
    signal,
  )) as { data?: Array<{ embedding?: unknown; index?: number }> };
  const data = [...(body.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return toVectors(data.map((item) => item.embedding), input.length);
}

/** Gemini's native `batchEmbedContents`. */
async function embedGoogle(config: EmbeddingRequestConfig, input: string[], signal?: AbortSignal): Promise<number[][]> {
  const model = config.model.startsWith("models/") ? config.model : `models/${config.model}`;
  const body = (await postJson(
    `${trimUrl(config.baseUrl)}/${model}:batchEmbedContents`,
    config.apiKey ? { "x-goog-api-key": config.apiKey } : {},
    {
      requests: input.map((text) => ({
        model,
        content: { parts: [{ text }] },
        ...(config.dimensions ? { outputDimensionality: config.dimensions } : {}),
      })),
    },
    signal,
  )) as { embeddings?: Array<{ values?: unknown }> };
  return toVectors((body.embeddings ?? []).map((item) => item.values), input.length);
}

/**
 * Embed texts with the configured provider.
 *
 * Example:
 * ```ts
 * const [vector] = await requestEmbeddings(
 *   { provider: "openai", baseUrl: "https://api.openai.com/v1", model: "text-embedding-3-small", apiKey },
 *   ["退货政策"],
 * );
 * ```
 */
export function requestEmbeddings(
  config: EmbeddingRequestConfig,
  input: string[],
  signal?: AbortSignal,
): Promise<number[][]> {
  if (input.length === 0) return Promise.resolve([]);
  if (!trimUrl(config.baseUrl)) {
    return Promise.reject(new Error("Embedding Base URL is not configured"));
  }
  return config.provider === "google"
    ? embedGoogle(config, input, signal)
    : embedOpenAIStyle(config, input, signal);
}
