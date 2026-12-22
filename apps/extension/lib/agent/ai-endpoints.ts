/**
 * Pure rules for AI endpoints: which ones exist, which is the default, and
 * which model a feature runs on. Storage is in `lib/storage/config-storage.ts`,
 * the harness side in `lib/agent/harness/ai-settings.ts`.
 */
import { isValidUrl } from "@hamhome/utils";
import type {
  AIConfig,
  AIEndpoint,
  AIEndpointSettings,
  AIModelChoice,
  AIProvider,
  AIScenario,
} from "@/types";
import { getDefaultBaseUrl, getDefaultModel, isAIProvider, requiresApiKey } from "./provider-config";

/** Every scenario, in the order the settings page shows them. */
export const AI_SCENARIOS: readonly AIScenario[] = [
  "assistant",
  "save",
  "batch",
  "vision",
  "tabs",
];

/** `chrome.storage.sync` takes 8 KB per item; these limits keep the list below it. */
export const MAX_AI_ENDPOINTS = 10;
export const MAX_ENDPOINT_MODELS = 10;

export const EMPTY_ENDPOINT_SETTINGS: AIEndpointSettings = { endpoints: [], scenarios: {} };

/** A provider's connection as remembered while another provider is the default. */
export type AIProviderConnection = Pick<AIConfig, "baseUrl" | "model" | "apiMode">;
export type AIProviderConnections = Partial<Record<AIProvider, AIProviderConnection>>;

/** What `sync:aiConfig`, `sync:aiEndpoints` and the remembered connections hold together. */
export interface AIEndpointState {
  config: AIConfig;
  settings: AIEndpointSettings;
  connections: AIProviderConnections;
}

/** A model of one endpoint, as a feature uses it. */
export interface ResolvedAIModel {
  endpoint: AIEndpoint;
  model: string;
}

/**
 * The provider an endpoint id belongs to. Undefined for an id HamHome did not make.
 *
 * Example:
 * ```ts
 * endpointProvider("ollama-k3f9"); // "ollama"
 * ```
 */
export function endpointProvider(id: string): AIProvider | undefined {
  const provider = id.split("-", 1)[0];
  return isAIProvider(provider) ? provider : undefined;
}

/**
 * An id for a new endpoint. The suffix is random and never reused, so a key
 * another device still holds for a deleted endpoint cannot reach a new one.
 */
export function createEndpointId(provider: AIProvider, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  for (;;) {
    const suffix = Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, "0");
    const id = `${provider}-${suffix}`;
    if (!used.has(id)) return id;
  }
}

/**
 * A new endpoint of a provider, with the provider's preset address and model.
 *
 * Example:
 * ```ts
 * createEndpoint("ollama", { name: "Home server" });
 * // { id: "ollama-k3f9ab", name: "Home server", provider: "ollama", baseUrl: "http://localhost:11434/v1", model: "llama3.2" }
 * ```
 */
export function createEndpoint(
  provider: AIProvider,
  options: { name?: string; taken?: Iterable<string> } = {},
): AIEndpoint {
  return {
    id: createEndpointId(provider, options.taken),
    ...(options.name ? { name: options.name } : {}),
    provider,
    baseUrl: getDefaultBaseUrl(provider),
    model: getDefaultModel(provider),
  };
}

/** Whether an endpoint needs a key to answer. Ollama on this machine does not. */
export function endpointNeedsKey(id: string): boolean {
  const provider = endpointProvider(id);
  return provider ? requiresApiKey(provider) : true;
}

/** The default endpoint, read from the AI config. */
export function getDefaultEndpoint(config: AIConfig): AIEndpoint {
  // An older HamHome changes the provider without knowing `endpoint`, so one
  // that belongs to another provider says nothing about this connection.
  const identity =
    config.endpoint && endpointProvider(config.endpoint.id) === config.provider
      ? config.endpoint
      : undefined;
  return {
    id: identity?.id ?? config.provider,
    ...(identity?.name ? { name: identity.name } : {}),
    provider: config.provider,
    baseUrl: config.baseUrl ?? "",
    model: config.model ?? "",
    ...(identity?.models?.length ? { models: identity.models } : {}),
    ...(config.apiMode ? { apiMode: config.apiMode } : {}),
    ...(config.smallModelMode ? { smallModelMode: true } : {}),
  };
}

/** Whether an endpoint says no more than its provider's connection, as before endpoints existed. */
function isPlainEndpoint(endpoint: AIEndpoint): boolean {
  return endpoint.id === endpoint.provider && !endpoint.name && !endpoint.models?.length;
}

/** The AI config fields that make an endpoint the default one. */
export function toDefaultEndpointFields(
  endpoint: AIEndpoint,
): Pick<AIConfig, "provider" | "baseUrl" | "model" | "apiMode" | "smallModelMode" | "endpoint"> {
  return {
    provider: endpoint.provider,
    baseUrl: endpoint.baseUrl ?? "",
    model: endpoint.model ?? "",
    apiMode: endpoint.apiMode,
    smallModelMode: endpoint.smallModelMode === true,
    endpoint: isPlainEndpoint(endpoint)
      ? undefined
      : {
          id: endpoint.id,
          ...(endpoint.name ? { name: endpoint.name } : {}),
          ...(endpoint.models?.length ? { models: endpoint.models } : {}),
        },
  };
}

/**
 * Every endpoint, the default one first. Skipped are a stale copy of the
 * default one, which an older HamHome leaves when it changes the provider, and
 * endpoints of a provider only a newer HamHome knows.
 */
export function listEndpoints(config: AIConfig, settings: AIEndpointSettings): AIEndpoint[] {
  const main = getDefaultEndpoint(config);
  return [
    main,
    ...settings.endpoints.filter(
      (endpoint) => endpoint.id !== main.id && endpointProvider(endpoint.id) === endpoint.provider,
    ),
  ];
}

/**
 * Where an endpoint is, for lists.
 *
 * Example:
 * ```ts
 * getEndpointHost({ provider: "openai", baseUrl: "https://api.openai.com/v1" }); // "api.openai.com"
 * ```
 */
export function getEndpointHost(endpoint: Pick<AIEndpoint, "provider" | "baseUrl">): string {
  const address = endpoint.baseUrl?.trim() || getDefaultBaseUrl(endpoint.provider);
  return isValidUrl(address) ? new URL(address).host : address;
}

/** This computer and the address ranges of private networks, with or without a port. */
const LOCAL_HOST =
  /^(localhost|\[::1\]|[\w.-]+\.local|(0|10|127)(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})(:\d+)?$/i;

/**
 * Whether an endpoint is on this computer or in the local network. Such a
 * server usually works on one request at a time.
 *
 * Example:
 * ```ts
 * isLocalEndpoint({ provider: "ollama", baseUrl: "http://localhost:11434/v1" }); // true
 * ```
 */
export function isLocalEndpoint(endpoint: Pick<AIEndpoint, "provider" | "baseUrl">): boolean {
  return LOCAL_HOST.test(getEndpointHost(endpoint));
}

/** The model an endpoint answers with when nothing else is chosen. */
export function getEndpointModel(endpoint: Pick<AIEndpoint, "provider" | "model">): string {
  return endpoint.model?.trim() || getDefaultModel(endpoint.provider);
}

/** Every model of an endpoint that can be chosen, its own model first. */
export function getEndpointModels(endpoint: AIEndpoint): string[] {
  const models = [getEndpointModel(endpoint), ...(endpoint.models ?? [])];
  return [...new Set(models.map((model) => model.trim()).filter(Boolean))];
}

/**
 * The model a scenario runs on: the one chosen for it, or the default
 * endpoint's. A choice whose endpoint is gone counts as none, and one whose
 * model is gone follows the endpoint's own model.
 *
 * Example:
 * ```ts
 * resolveScenarioModel("batch", config, { endpoints: [ollama], scenarios: { batch: { endpointId: ollama.id } } });
 * // { endpoint: ollama, model: "qwen3:4b" }
 * ```
 */
export function resolveScenarioModel(
  scenario: AIScenario | undefined,
  config: AIConfig,
  settings: AIEndpointSettings,
): ResolvedAIModel {
  const endpoints = listEndpoints(config, settings);
  const choice = scenario && settings.scenarios[scenario];
  const chosen = choice && endpoints.find((endpoint) => endpoint.id === choice.endpointId);
  const endpoint = chosen ?? endpoints[0];
  const model =
    chosen && choice?.model && getEndpointModels(chosen).includes(choice.model)
      ? choice.model
      : getEndpointModel(endpoint);
  return { endpoint, model };
}

/** Remove choices that point nowhere, so a later endpoint cannot inherit one. */
function pruneScenarios(
  scenarios: AIEndpointSettings["scenarios"],
  endpoints: AIEndpoint[],
): AIEndpointSettings["scenarios"] {
  const ids = new Set(endpoints.map((endpoint) => endpoint.id));
  return Object.fromEntries(
    Object.entries(scenarios).filter(([, choice]) => choice && ids.has(choice.endpointId)),
  );
}

/** Add an endpoint to the list, or replace the one with its id, the default one included. */
export function putEndpoint(state: AIEndpointState, endpoint: AIEndpoint): AIEndpointState {
  if (endpoint.id === getDefaultEndpoint(state.config).id) {
    return { ...state, config: { ...state.config, ...toDefaultEndpointFields(endpoint) } };
  }
  const { endpoints } = state.settings;
  const exists = endpoints.some((item) => item.id === endpoint.id);
  return {
    ...state,
    settings: {
      ...state.settings,
      endpoints: exists
        ? endpoints.map((item) => (item.id === endpoint.id ? endpoint : item))
        : [...endpoints, endpoint],
    },
  };
}

/** Change some fields of an endpoint. One that was deleted meanwhile stays deleted. */
export function patchEndpoint(
  state: AIEndpointState,
  id: string,
  patch: Partial<Omit<AIEndpoint, "id" | "provider">>,
): AIEndpointState {
  const endpoint = listEndpoints(state.config, state.settings).find((item) => item.id === id);
  return endpoint ? putEndpoint(state, { ...endpoint, ...patch }) : state;
}

/** Delete an endpoint. The default one stays: another has to become the default first. */
export function removeEndpoint(state: AIEndpointState, id: string): AIEndpointState {
  const main = getDefaultEndpoint(state.config);
  if (id === main.id) return state;
  const endpoints = state.settings.endpoints.filter((endpoint) => endpoint.id !== id);
  // A remembered connection has its provider's plain id: it must not bring the endpoint back.
  const { [id as AIProvider]: _forgotten, ...connections } = state.connections;
  return {
    ...state,
    settings: { endpoints, scenarios: pruneScenarios(state.settings.scenarios, [main, ...endpoints]) },
    connections,
  };
}

/** Make a listed endpoint the default. The old default takes its place in the list. */
export function promoteEndpoint(state: AIEndpointState, id: string): AIEndpointState {
  const next = state.settings.endpoints.find((endpoint) => endpoint.id === id);
  if (!next) return state;
  const previous = getDefaultEndpoint(state.config);
  return {
    ...state,
    config: { ...state.config, ...toDefaultEndpointFields(next) },
    settings: {
      ...state.settings,
      endpoints: state.settings.endpoints
        .filter((endpoint) => endpoint.id !== previous.id)
        .map((endpoint) => (endpoint.id === id ? previous : endpoint)),
    },
  };
}

/** Choose the model of a scenario; null lets it follow the default endpoint again. */
export function assignScenario(
  settings: AIEndpointSettings,
  scenario: AIScenario,
  choice: AIModelChoice | null,
): AIEndpointSettings {
  const { [scenario]: _previous, ...others } = settings.scenarios;
  return { ...settings, scenarios: choice ? { ...others, [scenario]: choice } : others };
}

/**
 * Point the default endpoint at another provider.
 * - An endpoint of that provider in the list becomes the default, and trades
 *   places with the old one.
 * - Otherwise the provider's connection as last used on this device, or its
 *   preset, takes over. The old connection is remembered the same way, unless
 *   the user would miss the old endpoint: one of several, named, with more
 *   models, or chosen for a scenario. That one stays in the list.
 */
export function switchDefaultProvider(state: AIEndpointState, provider: AIProvider): AIEndpointState {
  const { config, settings, connections } = state;
  if (provider === config.provider) return state;

  const candidates = settings.endpoints.filter((endpoint) => endpoint.provider === provider);
  const listed = candidates.find((endpoint) => endpoint.id === provider) ?? candidates[0];
  if (listed) return promoteEndpoint(state, listed.id);

  const previous = getDefaultEndpoint(config);
  const keep =
    settings.endpoints.length > 0 ||
    !isPlainEndpoint(previous) ||
    Object.values(settings.scenarios).some((choice) => choice?.endpointId === previous.id);
  const { baseUrl, model, apiMode } = toDefaultEndpointFields(previous);
  const saved = connections[provider];
  return {
    config: {
      ...config,
      provider,
      baseUrl: saved?.baseUrl ?? getDefaultBaseUrl(provider),
      model: saved?.model ?? getDefaultModel(provider),
      apiMode: saved?.apiMode,
      endpoint: undefined,
    },
    settings: keep ? { ...settings, endpoints: [...settings.endpoints, previous] } : settings,
    connections: keep
      ? connections
      : { ...connections, [config.provider]: { baseUrl, model, apiMode } },
  };
}
