import type { ProbeResult } from "@pi-web-harness/protocol";
import { getAgentClient } from "./agent-client";
import { toProviderProfile, type ProviderSettings } from "./provider-profiles";

/**
 * The settings page's access to the harness: provider profiles, the key
 * vault (this device only, write-only) and the connection test. Only the
 * extension's own pages may use it; content scripts are refused these
 * commands by the host.
 */
class ProviderSettingsService {
  /** Put the profile of the provider being edited, so a key or a test has something to attach to. */
  async ensureProfile(settings: ProviderSettings): Promise<void> {
    const client = getAgentClient();
    const existing = (await client.providers.list()).find((item) => item.id === settings.provider);
    await client.providers.put(toProviderProfile(settings, existing));
  }

  /** Whether the vault holds a key for the provider. The key itself is never read back. */
  async hasKey(provider: string): Promise<boolean> {
    const providers = await getAgentClient().providers.list();
    return providers.find((item) => item.id === provider)?.credential.configured ?? false;
  }

  /**
   * Example:
   * ```ts
   * await providerSettingsService.saveKey(aiConfig, typedKey);
   * ```
   */
  async saveKey(settings: ProviderSettings, apiKey: string): Promise<void> {
    await this.ensureProfile(settings);
    await getAgentClient().providers.setCredential(settings.provider, apiKey.trim());
  }

  async clearKey(provider: string): Promise<void> {
    await getAgentClient().providers.clearCredential(provider);
  }

  /** One small request to the endpoint with the selected model. */
  async test(settings: ProviderSettings): Promise<ProbeResult> {
    await this.ensureProfile(settings);
    return getAgentClient().providers.test(settings.provider, settings.model?.trim() || undefined);
  }

  /** The models the endpoint lists, read from it now. */
  async listModels(settings: ProviderSettings): Promise<string[]> {
    await this.ensureProfile(settings);
    const models = await getAgentClient().models.list({ providerId: settings.provider, refresh: true });
    return [...new Set(models.filter((model) => model.providerId === settings.provider).map((model) => model.id))];
  }
}

export const providerSettingsService = new ProviderSettingsService();
