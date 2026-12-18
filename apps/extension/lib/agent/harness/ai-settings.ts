import type { HarnessClient } from "@pi-web/client";
import type { ProviderInfo } from "@pi-web/protocol";
import { createLogger } from "@hamhome/utils";
import type { AIConfig, AIProvider } from "@/types";
import type { AIStatus } from "../ai-status";
import { getDefaultModel } from "../provider-config";
import {
  providerNeedsKey,
  sameProfile,
  toProviderProfile,
  type ProviderSettings,
} from "./provider-profiles";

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

async function putProfile(
  client: SettingsClient,
  settings: ProviderSettings,
  existing: ProviderInfo[],
): Promise<void> {
  const current = existing.find((provider) => provider.id === settings.provider);
  const profile = toProviderProfile(settings, current);
  if (!current || !sameProfile(current, profile)) {
    await client.providers.put(profile);
  }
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
    await putProfile(client, { provider, ...connection }, existing);
    if (connection.apiKey?.trim()) {
      await client.providers.setCredential(provider, connection.apiKey.trim());
    }
  }

  if (config) {
    await putProfile(client, config, existing);
    if (config.apiKey?.trim()) {
      await client.providers.setCredential(config.provider, config.apiKey.trim());
    }
    await client.models.setDefault({
      providerId: config.provider,
      modelId: config.model?.trim() || getDefaultModel(config.provider),
    });
    await storage.setItem(AI_CONFIG_KEY, withoutKey(config));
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
 * Make the harness follow the synced AI config: the active provider's profile
 * (address, kind, model) and the default model. Runs at start and whenever
 * `sync:aiConfig` changes, here or on another device. Does nothing for a
 * config the user never saved.
 *
 * A key that shows up in the synced config later (written by a device still
 * on an older HamHome, or by a test fixture) moves into this device's vault
 * as well and is removed from synced storage.
 */
export async function applyAIConfig(client: SettingsClient, config?: AIConfig | null): Promise<void> {
  const stored: LegacyAIConfig | null =
    config ?? (await storage.getItem<LegacyAIConfig>(AI_CONFIG_KEY));
  if (!stored) return;

  const existing = await client.providers.list();
  await putProfile(client, stored, existing);
  if (stored.apiKey !== undefined) {
    if (stored.apiKey.trim()) {
      await client.providers.setCredential(stored.provider, stored.apiKey.trim());
    }
    // Strip it from the config as stored now, unless a newer write replaced it.
    const latest = await storage.getItem<LegacyAIConfig>(AI_CONFIG_KEY);
    if (latest && latest.provider === stored.provider && latest.apiKey === stored.apiKey) {
      await storage.setItem(AI_CONFIG_KEY, withoutKey(latest));
    }
  }
  const modelId = stored.model?.trim() || getDefaultModel(stored.provider);
  const current = await client.models.getDefault();
  if (current?.providerId !== stored.provider || current.modelId !== modelId) {
    await client.models.setDefault({ providerId: stored.provider, modelId });
  }
}

/**
 * What AI features can use now: a default model whose provider has a key, or
 * needs none.
 */
export async function readAIStatus(client: SettingsClient): Promise<AIStatus> {
  const model = await client.models.getDefault();
  if (!model) return { configured: false };
  const provider = (await client.providers.list()).find((item) => item.id === model.providerId);
  const configured =
    !!provider && (provider.credential.configured || !providerNeedsKey(provider.id));
  return { configured, providerId: model.providerId, modelId: model.modelId, endpoint: provider?.baseUrl };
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
