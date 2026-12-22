import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBookmarks } from "@/contexts/BookmarkContext";
import {
  createEndpoint,
  EMPTY_ENDPOINT_SETTINGS,
  endpointNeedsKey,
  getDefaultEndpoint,
  getEndpointModels,
  listEndpoints,
  MAX_AI_ENDPOINTS,
} from "@/lib/agent/ai-endpoints";
import { providerSettingsService } from "@/lib/agent/harness/provider-settings-service";
import { configStorage } from "@/lib/storage";
import type { AIEndpoint, AIEndpointSettings, AIModelChoice, AIProvider, AIScenario } from "@/types";

/** An endpoint as the settings page shows it. */
export interface AIEndpointItem {
  endpoint: AIEndpoint;
  /** The user's name for it, or its provider's. */
  name: string;
  models: string[];
  isDefault: boolean;
  /** Whether this device holds a key for it. */
  hasKey: boolean;
  /** Whether it can answer on this device: it has a key, or needs none. */
  ready: boolean;
}

export interface UseAIEndpointsReturn {
  /** The default endpoint first. Never empty. */
  items: AIEndpointItem[];
  /** The endpoint whose form is open while there are several; the only one is always open. */
  openId: string | null;
  scenarios: AIEndpointSettings["scenarios"];
  canAdd: boolean;
  setOpenId: (id: string | null) => void;
  /** Adds an endpoint with the provider's presets, and opens its form. */
  addEndpoint: (provider: AIProvider) => Promise<void>;
  setDefaultEndpoint: (id: string) => Promise<void>;
  /** Deletes an endpoint and the key this device holds for it. */
  deleteEndpoint: (id: string) => Promise<void>;
  setScenarioModel: (scenario: AIScenario, choice: AIModelChoice | null) => Promise<void>;
}

/**
 * The AI endpoints of the settings page: the list, which one is open, and the
 * model each feature runs on. Follows changes made elsewhere.
 *
 * Example:
 * ```tsx
 * const aiEndpoints = useAIEndpoints();
 * <AIScenarioCard items={aiEndpoints.items} scenarios={aiEndpoints.scenarios} onChange={aiEndpoints.setScenarioModel} />
 * ```
 */
export function useAIEndpoints(): UseAIEndpointsReturn {
  const { t } = useTranslation(["settings"]);
  const { aiConfig } = useBookmarks();
  const [settings, setSettings] = useState<AIEndpointSettings>(EMPTY_ENDPOINT_SETTINGS);
  const [keyIds, setKeyIds] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void configStorage.getAIEndpoints().then((stored) => active && setSettings(stored));
    const stop = configStorage.watchAIEndpoints(setSettings);
    return () => {
      active = false;
      stop();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = () =>
      void providerSettingsService
        .listKeyIds()
        .then((ids) => active && setKeyIds(new Set(ids)))
        .catch(() => undefined);
    refresh();
    const stop = providerSettingsService.onChange(refresh);
    return () => {
      active = false;
      stop();
    };
  }, []);

  const providerName = useCallback(
    (provider: AIProvider) => t(`settings:settings.providers.${provider}`),
    [t],
  );

  const items = useMemo<AIEndpointItem[]>(
    () =>
      listEndpoints(aiConfig, settings).map((endpoint, index) => {
        const hasKey = keyIds.has(endpoint.id);
        return {
          endpoint,
          name: endpoint.name?.trim() || providerName(endpoint.provider),
          models: getEndpointModels(endpoint),
          isDefault: index === 0,
          hasKey,
          ready: hasKey || !endpointNeedsKey(endpoint.id),
        };
      }),
    [aiConfig, settings, keyIds, providerName],
  );

  const addEndpoint = async (provider: AIProvider) => {
    if (items.length >= MAX_AI_ENDPOINTS) return;
    const names = new Set(items.map((item) => item.name));
    const base = providerName(provider);
    let name = base;
    for (let number = 2; names.has(name); number++) name = `${base} ${number}`;
    const endpoint = createEndpoint(provider, {
      name: name === base ? undefined : name,
      taken: items.map((item) => item.endpoint.id),
    });
    await configStorage.saveAIEndpoint(endpoint);
    setOpenId(endpoint.id);
  };

  const deleteEndpoint = async (id: string) => {
    if (id === getDefaultEndpoint(aiConfig).id) return;
    await configStorage.deleteAIEndpoint(id);
    await providerSettingsService.deleteProfile(id);
  };

  return {
    items,
    openId,
    scenarios: settings.scenarios,
    canAdd: items.length < MAX_AI_ENDPOINTS,
    setOpenId,
    addEndpoint,
    setDefaultEndpoint: (id) => configStorage.setDefaultAIEndpoint(id),
    deleteEndpoint,
    setScenarioModel: (scenario, choice) => configStorage.setAIScenario(scenario, choice),
  };
}
