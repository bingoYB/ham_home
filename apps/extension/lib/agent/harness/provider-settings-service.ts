import type { ProbeResult } from "@pi-web-harness/protocol";
import type { AIEndpoint } from "@/types";
import { getAgentClient } from "./agent-client";
import { toProviderProfile } from "./provider-profiles";

/**
 * The settings page's access to the harness: endpoint profiles, the key
 * vault (this device only, write-only) and the connection test. Only the
 * extension's own pages may use it; content scripts are refused these
 * commands by the host. A new endpoint has to be saved before any of these:
 * the background deletes profiles of endpoints it does not find in storage.
 */
class ProviderSettingsService {
  /** Put the profile of the endpoint being edited, so a key or a test has something to attach to. */
  async ensureProfile(endpoint: AIEndpoint): Promise<void> {
    await getAgentClient().providers.put(toProviderProfile(endpoint));
  }

  /** The ids of the endpoints this device's vault holds a key for. Keys themselves are never read back. */
  async listKeyIds(): Promise<string[]> {
    const providers = await getAgentClient().providers.list();
    return providers.filter((item) => item.credential.configured).map((item) => item.id);
  }

  /** Whether the vault holds a key for the endpoint. */
  async hasKey(endpointId: string): Promise<boolean> {
    return (await this.listKeyIds()).includes(endpointId);
  }

  /**
   * Example:
   * ```ts
   * await providerSettingsService.saveKey(endpoint, typedKey);
   * ```
   */
  async saveKey(endpoint: AIEndpoint, apiKey: string): Promise<void> {
    await this.ensureProfile(endpoint);
    await getAgentClient().providers.setCredential(endpoint.id, apiKey.trim());
  }

  async clearKey(endpointId: string): Promise<void> {
    await getAgentClient().providers.clearCredential(endpointId);
  }

  /** Delete an endpoint's profile and key from this device. */
  async deleteProfile(endpointId: string): Promise<void> {
    await getAgentClient().providers.delete(endpointId);
  }

  /** Calls back when a profile or a key changes, here or in another tab. */
  onChange(callback: () => void): () => void {
    return getAgentClient().subscribe((event) => {
      if (event.kind === "providers.changed") callback();
    });
  }

  /** One small request to the endpoint with the selected model. */
  async test(endpoint: AIEndpoint): Promise<ProbeResult> {
    await this.ensureProfile(endpoint);
    return getAgentClient().providers.test(endpoint.id, endpoint.model?.trim() || undefined);
  }

  /** The models the endpoint lists, read from it now. */
  async listModels(endpoint: AIEndpoint): Promise<string[]> {
    await this.ensureProfile(endpoint);
    const models = await getAgentClient().models.list({ providerId: endpoint.id, refresh: true });
    return [...new Set(models.filter((model) => model.providerId === endpoint.id).map((model) => model.id))];
  }
}

export const providerSettingsService = new ProviderSettingsService();
