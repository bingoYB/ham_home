import type { HarnessClient } from "@pi-web-harness/client";
import type { ProviderInfo } from "@pi-web-harness/protocol";
import { createLogger } from "@hamhome/utils";
import { configStorage, DEFAULT_AI_CONFIG } from "@/lib/storage/config-storage";
import type { AIConfig, AIEndpoint, AIEndpointSettings, AIProvider, AIScenario } from "@/types";
import {
  endpointNeedsKey,
  endpointProvider,
  getDefaultEndpoint,
  getEndpointModel,
  listEndpoints,
  resolveScenarioModel,
  type ResolvedAIModel,
} from "../ai-endpoints";
import type { AIModelStatus, AIStatus } from "../ai-status";
import { getEndpointName, sameProfile, toProviderProfile } from "./provider-profiles";

const logger = createLogger({ namespace: "AgentHarnessSettings" });

/** Set once the stored keys have moved into the harness vault. */
export const AI_MIGRATION_KEY = "local:aiHarnessMigration" as const;
const AI_CONFIG_KEY = "sync:aiConfig" as const;
const CONNECTIONS_KEY = "local:aiProviderConnections" as const;

/** The AI config as stored before the migration: it carried the key. */
type LegacyAIConfig = AIConfig & { apiKey?: string };
type LegacyConnection = Partial<Pick<LegacyAIConfig, "apiKey" | "baseUrl" | "model" | "apiMode">>;
type LegacyConnections = Partial<Record<AIProvider, LegacyConnection>>;

type SettingsClient = Pick<HarnessClient, "providers" | "models">;

function withoutKey<T extends { apiKey?: string }>(value: T): Omit<T, "apiKey"> {
  const { apiKey: _apiKey, ...rest } = value;
  return rest;
}

/** A stored value as text, the same whatever the order of its keys. */
function canonical(value: unknown): string | undefined {
  return JSON.stringify(value ?? null, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  );
}

/** How long to wait for the change event of a write before going on without it. */
const CHANGE_EVENT_WAIT_MS = 2_000;

/**
 * Write the synced AI config back without its key. `read` is the config as
 * read from storage. Storage has no compare-and-set, so a write that lands
 * between that read and this write (the settings page, another device) would
 * be lost. The change event of this write names the value it replaced: when
 * that is not what was read, it is put back.
 */
async function storeWithoutKey(read: LegacyAIConfig): Promise<void> {
  const stripped = withoutKey(read);
  let stop: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const replaced = new Promise<{ value: LegacyAIConfig | null } | null>((resolve) => {
    stop = storage.watch<LegacyAIConfig>(AI_CONFIG_KEY, (next, previous) => {
      if (canonical(next) === canonical(stripped)) resolve({ value: previous });
    });
    timer = setTimeout(() => resolve(null), CHANGE_EVENT_WAIT_MS);
  });
  try {
    await storage.setItem(AI_CONFIG_KEY, stripped);
    const change = await replaced;
    if (change && canonical(change.value) !== canonical(read)) {
      logger.warn("An AI config written while its key was being removed is put back");
      if (change.value) await storage.setItem(AI_CONFIG_KEY, change.value);
      else await storage.removeItem(AI_CONFIG_KEY);
    }
  } finally {
    stop?.();
    clearTimeout(timer);
  }
}

async function putProfile(
  client: SettingsClient,
  endpoint: AIEndpoint,
  existing: ProviderInfo[],
): Promise<void> {
  const current = existing.find((provider) => provider.id === endpoint.id);
  const profile = toProviderProfile(endpoint);
  if (!current || !sameProfile(current, profile)) {
    await client.providers.put(profile);
  }
}

/** The AI settings as stored, or null while the user never saved any. */
export async function readAISettings(): Promise<{ config: AIConfig; settings: AIEndpointSettings } | null> {
  const [config, settings] = await Promise.all([
    storage.getItem<AIConfig>(AI_CONFIG_KEY),
    configStorage.getAIEndpoints(),
  ]);
  if (!config && settings.endpoints.length === 0) return null;
  return { config: config ?? DEFAULT_AI_CONFIG, settings };
}

/**
 * Move AI provider settings into the harness, once per device: every
 * provider ham_home knows (the active one in `sync:aiConfig`, the others in
 * `local:aiProviderConnections`) becomes a harness profile, its key goes into
 * the harness vault, and the key is then removed from extension storage. The
 * rest of the AI config stays in synced storage, so other devices get the
 * provider, address and model, and only need the key entered again.
 *
 * A key is removed only after the vault holds it; when a step fails the
 * migration stops and runs again at the next start.
 */
export async function migrateAISettings(client: SettingsClient): Promise<void> {
  if (await storage.getItem(AI_MIGRATION_KEY)) return;

  const config = await storage.getItem<LegacyAIConfig>(AI_CONFIG_KEY);
  const connections = (await storage.getItem<LegacyConnections>(CONNECTIONS_KEY)) ?? {};
  const existing = await client.providers.list();

  for (const [provider, connection] of Object.entries(connections) as [AIProvider, LegacyConnection][]) {
    if (!connection || provider === config?.provider) continue;
    await putProfile(client, { ...connection, id: provider, provider }, existing);
    if (connection.apiKey?.trim()) {
      await client.providers.setCredential(provider, connection.apiKey.trim());
    }
  }

  if (config) {
    const endpoint = getDefaultEndpoint(config);
    await putProfile(client, endpoint, existing);
    if (config.apiKey?.trim()) {
      await client.providers.setCredential(endpoint.id, config.apiKey.trim());
    }
    await client.models.setDefault({ providerId: endpoint.id, modelId: getEndpointModel(endpoint) });
    await storeWithoutKey(config);
  }

  const keptConnections = Object.fromEntries(
    Object.entries(connections).map(([provider, connection]) => [provider, withoutKey(connection ?? {})]),
  );
  await storage.setItem(CONNECTIONS_KEY, keptConnections);
  await storage.setItem(AI_MIGRATION_KEY, { version: 1, migratedAt: Date.now() });
  logger.info("AI provider settings moved to the harness", {
    providers: Object.keys(connections).length + (config ? 1 : 0),
  });
}

/**
 * Move a key that shows up in the synced config later (written by a device
 * still on an older HamHome, or by a test fixture) into this device's vault,
 * and remove it from synced storage.
 */
async function moveStrayKey(client: SettingsClient, config: LegacyAIConfig): Promise<void> {
  if (config.apiKey === undefined) return;
  if (config.apiKey.trim()) {
    const endpoint = getDefaultEndpoint(config);
    await putProfile(client, endpoint, await client.providers.list());
    await client.providers.setCredential(endpoint.id, config.apiKey.trim());
  }
  // Strip it from the config as stored now, unless a newer write replaced it.
  const latest = await storage.getItem<LegacyAIConfig>(AI_CONFIG_KEY);
  if (latest && latest.provider === config.provider && latest.apiKey === config.apiKey) {
    await storeWithoutKey(latest);
  }
}

/**
 * Whether HamHome made this profile for an added endpoint. A provider's plain
 * id can also be a connection remembered for later, so it proves nothing.
 */
function isAddedEndpoint(id: string): boolean {
  const provider = endpointProvider(id);
  return provider !== undefined && provider !== id;
}

/**
 * Make the harness follow the AI settings: a profile for every endpoint
 * (address, kind, models), and the assistant's model as the default one. Runs
 * at start and whenever the settings change, here or on another device. Does
 * nothing while the user never saved any.
 *
 * An added endpoint that is gone from the settings was deleted, maybe on
 * another device: its profile and key are deleted here too.
 */
export async function applyAISettings(client: SettingsClient, written?: AIConfig | null): Promise<void> {
  const config = written ?? (await storage.getItem<LegacyAIConfig>(AI_CONFIG_KEY));
  if (config) await moveStrayKey(client, config);

  // Profiles are listed before the settings are read. A new endpoint is saved
  // before its profile is made, so one listed here is in the settings by now.
  const existing = await client.providers.list();
  const stored = await readAISettings();
  if (!stored) return;

  const endpoints = listEndpoints(stored.config, stored.settings);
  const usable = new Set<string>();
  for (const endpoint of endpoints) {
    try {
      await putProfile(client, endpoint, existing);
      usable.add(endpoint.id);
    } catch (error) {
      // An address that is still being typed must not hold up the other endpoints.
      logger.warn("An AI endpoint cannot be used yet", { id: endpoint.id, error: String(error) });
    }
  }

  const { endpoint, model } = resolveScenarioModel("assistant", stored.config, stored.settings);
  const next = usable.has(endpoint.id) ? { providerId: endpoint.id, modelId: model } : null;
  const current = await client.models.getDefault();
  if (current?.providerId !== next?.providerId || current?.modelId !== next?.modelId) {
    await client.models.setDefault(next);
  }

  const kept = new Set(endpoints.map((item) => item.id));
  for (const { id } of existing) {
    if (isAddedEndpoint(id) && !kept.has(id)) await client.providers.delete(id);
  }
}

/**
 * What AI features can use now: the default endpoint, and each scenario's own
 * choice, with whether its endpoint has an address and the key it needs.
 */
export async function readAIStatus(client: SettingsClient): Promise<AIStatus> {
  const stored = await readAISettings();
  if (!stored) return { configured: false };
  const profiles = new Map((await client.providers.list()).map((profile) => [profile.id, profile]));
  const statusOf = ({ endpoint, model }: ResolvedAIModel): AIModelStatus => {
    const profile = profiles.get(endpoint.id);
    return {
      configured: !!profile && (profile.credential.configured || !endpointNeedsKey(endpoint.id)),
      providerId: endpoint.id,
      name: getEndpointName(endpoint),
      modelId: model,
      ...(profile?.baseUrl ? { endpoint: profile.baseUrl } : {}),
    };
  };

  const scenarios = Object.fromEntries(
    (Object.keys(stored.settings.scenarios) as AIScenario[]).map((scenario) => [
      scenario,
      statusOf(resolveScenarioModel(scenario, stored.config, stored.settings)),
    ]),
  );
  return {
    ...statusOf(resolveScenarioModel(undefined, stored.config, stored.settings)),
    ...(Object.keys(scenarios).length > 0 ? { scenarios } : {}),
  };
}

/**
 * Keep the "AI configured" status in step with the harness. Reads never
 * overlap: a refresh asked for during a read makes it read once more when it
 * ends, so an older read is never written after a newer one. Callers that
 * join a running refresh wait for that last read.
 */
export function createAIStatusRefresher(
  client: SettingsClient,
  write: (status: AIStatus) => Promise<void>,
): () => Promise<void> {
  let running: Promise<void> | null = null;
  let stale = false;
  return () => {
    stale = true;
    running ??= (async () => {
      try {
        while (stale) {
          stale = false;
          await write(await readAIStatus(client));
        }
      } finally {
        running = null;
      }
    })();
    return running;
  };
}
