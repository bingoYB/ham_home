import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProbeResult } from "@pi-web-harness/protocol";
import { useBookmarks } from "@/contexts/BookmarkContext";
import type { AIEndpointItem } from "@/hooks/useAIEndpoints";
import { getProviderModels } from "@/lib/agent";
import { MAX_ENDPOINT_MODELS } from "@/lib/agent/ai-endpoints";
import { providerSettingsService } from "@/lib/agent/harness/provider-settings-service";
import { configStorage } from "@/lib/storage";
import type { AIEndpoint, AIProvider } from "@/types";

export interface FormResult {
  status: "success" | "error";
  message: string;
}

export interface UseAIEndpointFormReturn {
  name: string;
  /** The key being typed; the saved key is never read back. */
  apiKey: string;
  baseUrl: string;
  model: string;
  isBusy: boolean;
  isTesting: boolean;
  testResult: FormResult | null;
  isFetchingModels: boolean;
  fetchResult: FormResult | null;
  /** The models the endpoint listed when asked. */
  remoteModels: string[];
  /** Preset models of the provider that the endpoint did not list. */
  recommendedModels: string[];
  /** Models besides the endpoint's own that features and the chat can use. */
  extraModels: string[];
  canAddModel: boolean;
  setName: (value: string) => void;
  setApiKey: (value: string) => void;
  setBaseUrl: (value: string) => void;
  setModel: (value: string) => void;
  /** Saves changed fields at once. */
  save: (patch: Partial<Omit<AIEndpoint, "id" | "provider">>) => Promise<void>;
  saveApiKey: () => Promise<void>;
  clearApiKey: () => Promise<void>;
  changeProvider: (provider: AIProvider) => Promise<void>;
  /** Adds a model to the extra ones, or removes it. */
  toggleModel: (model: string) => void;
  testConnection: () => Promise<void>;
  fetchModels: () => Promise<void>;
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** A readable message for a failed connection test. */
function probeMessage(result: Extract<ProbeResult, { ok: false }>, t: Translate): string {
  const reason = t(`settings:settings.ai.probe.${result.reason}`);
  return t("settings:settings.ai.testFailed", {
    reason: result.detail ? `${reason} (${result.detail})` : reason,
  });
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The fields of one endpoint while they are edited: drafts, the connection
 * test and the model list. Mount the form with the endpoint id as its key: a
 * field that commits late then still saves to the endpoint it was typed for.
 *
 * Example:
 * ```tsx
 * const form = useAIEndpointForm(item);
 * <Input value={form.baseUrl} onChange={(e) => form.setBaseUrl(e.target.value)} onBlur={() => form.save({ baseUrl: form.baseUrl })} />
 * ```
 */
export function useAIEndpointForm({ endpoint }: AIEndpointItem): UseAIEndpointFormReturn {
  const { t } = useTranslation(["common", "settings"]);
  const { updateAIConfig } = useBookmarks();
  const [name, setName] = useState(endpoint.name ?? "");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(endpoint.baseUrl ?? "");
  const [model, setModel] = useState(endpoint.model ?? "");
  const [isBusy, setIsBusy] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<FormResult | null>(null);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [fetchResult, setFetchResult] = useState<FormResult | null>(null);
  const [remoteModels, setRemoteModels] = useState<string[]>([]);
  const modelRequest = useRef(0);

  // Changes made elsewhere: another tab, another device or the assistant.
  useEffect(() => setName(endpoint.name ?? ""), [endpoint.name]);
  useEffect(() => setBaseUrl(endpoint.baseUrl ?? ""), [endpoint.baseUrl]);
  useEffect(() => setModel(endpoint.model ?? ""), [endpoint.model]);

  // A model list belongs to the address it came from.
  useEffect(() => {
    modelRequest.current++;
    setRemoteModels([]);
    setFetchResult(null);
    setIsFetchingModels(false);
  }, [baseUrl]);

  const save: UseAIEndpointFormReturn["save"] = (patch) => configStorage.updateAIEndpoint(endpoint.id, patch);

  /** Move a typed key into the vault and clear the field. */
  const saveApiKey = async () => {
    const key = apiKey.trim();
    if (!key) return;
    try {
      await providerSettingsService.saveKey({ ...endpoint, baseUrl, model }, key);
      setApiKey("");
    } catch (error) {
      setTestResult({
        status: "error",
        message: t("settings:settings.ai.apiKeySaveFailed", { error: errorText(error) }),
      });
    }
  };

  /** Save what is typed, before something uses the endpoint. Saved first: a profile needs an endpoint. */
  const saveDrafts = async () => {
    await save({ baseUrl, model });
    await saveApiKey();
  };

  const changeProvider = async (provider: AIProvider) => {
    if (isBusy || provider === endpoint.provider) return;
    setIsBusy(true);
    setTestResult(null);
    try {
      await saveDrafts();
      await updateAIConfig({ provider });
    } catch {
      setTestResult({ status: "error", message: t("settings:settings.ai.providerSaveFailed") });
    } finally {
      setIsBusy(false);
    }
  };

  const testConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      await saveDrafts();
      const result = await providerSettingsService.test({ ...endpoint, baseUrl, model });
      setTestResult(
        result.ok
          ? { status: "success", message: t("settings:settings.ai.testSuccess", { ms: result.latencyMs }) }
          : { status: "error", message: probeMessage(result, t) },
      );
    } catch (error) {
      setTestResult({ status: "error", message: errorText(error) });
    } finally {
      setIsTesting(false);
    }
  };

  const fetchModels = async () => {
    const request = ++modelRequest.current;
    setIsFetchingModels(true);
    setFetchResult(null);
    try {
      await saveDrafts();
      const models = await providerSettingsService.listModels({ ...endpoint, baseUrl, model });
      if (request !== modelRequest.current) return;
      setRemoteModels(models);
      setFetchResult({
        status: "success",
        message: t("settings:settings.ai.fetchModelsSuccess", { count: models.length }),
      });
    } catch (error) {
      if (request !== modelRequest.current) return;
      setRemoteModels([]);
      setFetchResult({
        status: "error",
        message: t("settings:settings.ai.fetchModelsFailed", { error: errorText(error) }),
      });
    } finally {
      if (request === modelRequest.current) setIsFetchingModels(false);
    }
  };

  const extraModels = (endpoint.models ?? []).filter((item) => item !== model.trim());
  const canAddModel = extraModels.length < MAX_ENDPOINT_MODELS - 1;

  const toggleModel = (value: string) => {
    const name = value.trim();
    if (extraModels.includes(name)) {
      void save({ models: extraModels.filter((item) => item !== name) });
    } else if (name && name !== model.trim() && canAddModel) {
      void save({ models: [...extraModels, name] });
    }
  };

  return {
    name,
    apiKey,
    baseUrl,
    model,
    isBusy,
    isTesting,
    testResult,
    isFetchingModels,
    fetchResult,
    remoteModels,
    recommendedModels: getProviderModels(endpoint.provider).filter((item) => !remoteModels.includes(item)),
    extraModels,
    canAddModel,
    setName,
    setApiKey,
    setBaseUrl,
    setModel,
    save,
    saveApiKey,
    clearApiKey: () => providerSettingsService.clearKey(endpoint.id),
    changeProvider,
    toggleModel,
    testConnection,
    fetchModels,
  };
}
