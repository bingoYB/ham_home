import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useBookmarks } from "@/contexts/BookmarkContext";
import type { ProbeResult } from "@pi-web-harness/protocol";
import { getProviderModels } from "@/lib/agent";
import { providerSettingsService } from "@/lib/agent/harness/provider-settings-service";
import type { AIConfig, AIProvider } from "@/types";

export interface UseAIConfigReturn {
  aiConfig: AIConfig;
  /** The key being typed; the saved key is never read back. */
  localApiKey: string;
  /** Whether this device's vault holds a key for the provider. */
  apiKeyConfigured: boolean;
  localBaseUrl: string;
  localModel: string;
  modelSelectorOpen: boolean;
  isFetchingModels: boolean;
  remoteModels: string[];
  modelFetchResult: { status: "success" | "error"; message: string } | null;
  isTesting: boolean;
  testResult: { status: "success" | "error" | "warning"; message: string } | null;
  isAdvancedOpen: boolean;
  newTag: string;
  recommendedModels: string[];
  isSwitchingProvider: boolean;
  setLocalApiKey: (val: string) => void;
  setLocalBaseUrl: (val: string) => void;
  setLocalModel: (val: string) => void;
  setModelSelectorOpen: (val: boolean) => void;
  setIsAdvancedOpen: (val: boolean) => void;
  setNewTag: (val: string) => void;
  updateAIConfig: (updates: Partial<AIConfig>) => Promise<void>;
  onProviderChange: (provider: AIProvider) => void;
  onSaveApiKey: () => Promise<void>;
  onClearApiKey: () => Promise<void>;
  onSaveModel: (provider: AIProvider, model: string) => void;
  onTestConnection: () => void;
  onFetchModels: () => void;
  onAddTag: () => void;
  onRemoveTag: (index: number) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** A readable message for a failed connection test. */
function probeMessage(result: Extract<ProbeResult, { ok: false }>, t: Translate): string {
  const reason = t(`settings:settings.ai.probe.${result.reason}`);
  return t("settings:settings.ai.testFailed", {
    reason: result.detail ? `${reason} (${result.detail})` : reason,
  });
}

export function useAIConfig(): UseAIConfigReturn {
  const { t } = useTranslation(["common", "settings"]);
  const { aiConfig, updateAIConfig } = useBookmarks();

  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: "success" | "error" | "warning";
    message: string;
  } | null>(null);
  const [newTag, setNewTag] = useState("");
  const [isSwitchingProvider, setIsSwitchingProvider] = useState(false);
  const switchingProviderRef = useRef(false);
  const activeProviderRef = useRef(aiConfig.provider);
  const modelRequestRef = useRef(0);
  const connectionTestRef = useRef(0);

  const [localApiKey, setLocalApiKey] = useState("");
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [localBaseUrl, setLocalBaseUrl] = useState("");
  const [localModel, setLocalModel] = useState("");
  const [modelSelectorOpen, setModelSelectorOpen] = useState(false);
  const [remoteModels, setRemoteModels] = useState<string[]>([]);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [modelFetchResult, setModelFetchResult] = useState<{
    status: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!switchingProviderRef.current) activeProviderRef.current = aiConfig.provider;
  }, [aiConfig.provider]);
  useEffect(() => {
    let cancelled = false;
    setLocalApiKey("");
    void providerSettingsService
      .hasKey(aiConfig.provider)
      .then((configured) => !cancelled && setApiKeyConfigured(configured))
      .catch(() => !cancelled && setApiKeyConfigured(false));
    return () => {
      cancelled = true;
    };
  }, [aiConfig.provider]);
  useEffect(() => setLocalBaseUrl(aiConfig.baseUrl || ""), [aiConfig.provider, aiConfig.baseUrl]);
  useEffect(() => setLocalModel(aiConfig.model || ""), [aiConfig.provider, aiConfig.model]);

  useEffect(() => {
    modelRequestRef.current++;
    setRemoteModels([]);
    setModelFetchResult(null);
    setIsFetchingModels(false);
  }, [aiConfig.provider, localBaseUrl]);

  const providerDraft = () => ({
    provider: activeProviderRef.current,
    baseUrl: localBaseUrl,
    model: localModel,
    apiMode: aiConfig.apiMode,
  });

  /** Move a typed key into the vault and clear the field. */
  const handleSaveApiKey = async () => {
    const key = localApiKey.trim();
    if (!key) return;
    try {
      await providerSettingsService.saveKey(providerDraft(), key);
      setLocalApiKey("");
      setApiKeyConfigured(true);
    } catch (error) {
      setTestResult({
        status: "error",
        message: t("settings:settings.ai.apiKeySaveFailed", {
          error: error instanceof Error ? error.message : String(error),
        }),
      });
    }
  };

  const handleClearApiKey = async () => {
    await providerSettingsService.clearKey(activeProviderRef.current);
    setApiKeyConfigured(false);
  };

  const recommendedModels = getProviderModels(aiConfig.provider).filter(
    (model) => !remoteModels.includes(model),
  );

  const handleProviderChange = async (provider: AIProvider) => {
    if (switchingProviderRef.current || provider === activeProviderRef.current) return;
    const previousProvider = activeProviderRef.current;
    switchingProviderRef.current = true;
    activeProviderRef.current = provider;
    setIsSwitchingProvider(true);
    modelRequestRef.current++;
    connectionTestRef.current++;
    setIsFetchingModels(false);
    setIsTesting(false);
    setTestResult(null);
    setModelSelectorOpen(false);

    try {
      // The model input commits on a short delay; save the actual drafts before
      // switching so a delayed blur cannot overwrite the next provider's model.
      await handleSaveApiKey();
      await updateAIConfig({ baseUrl: localBaseUrl, model: localModel });
      await updateAIConfig({ provider });
    } catch {
      activeProviderRef.current = previousProvider;
      setTestResult({ status: "error", message: t("settings:settings.ai.providerSaveFailed") });
    } finally {
      switchingProviderRef.current = false;
      setIsSwitchingProvider(false);
    }
  };

  const handleSaveModel = (provider: AIProvider, model: string) => {
    if (!switchingProviderRef.current && provider === activeProviderRef.current) {
      void updateAIConfig({ model });
    }
  };

  const handleTestConnection = async () => {
    const requestId = ++connectionTestRef.current;
    setIsTesting(true);
    setTestResult(null);

    try {
      await handleSaveApiKey();
      await updateAIConfig({ baseUrl: localBaseUrl, model: localModel });
      const result = await providerSettingsService.test(providerDraft());
      if (requestId !== connectionTestRef.current) return;

      setTestResult(
        result.ok
          ? { status: "success", message: t("settings:settings.ai.testSuccess", { ms: result.latencyMs }) }
          : { status: "error", message: probeMessage(result, t) },
      );
    } catch (error) {
      if (requestId !== connectionTestRef.current) return;
      const message =
        error instanceof Error ? error.message : "连接失败，请检查配置";
      setTestResult({ status: "error", message });
    } finally {
      if (requestId === connectionTestRef.current) setIsTesting(false);
    }
  };

  const handleFetchModels = async () => {
    const requestId = ++modelRequestRef.current;
    setIsFetchingModels(true);
    setModelFetchResult(null);
    setModelSelectorOpen(true);

    try {
      await handleSaveApiKey();
      const models = await providerSettingsService.listModels(providerDraft());
      if (requestId !== modelRequestRef.current) return;

      setRemoteModels(models);
      setModelFetchResult({
        status: "success",
        message: t("settings:settings.ai.fetchModelsSuccess", {
          count: models.length,
        }),
      });
    } catch (error) {
      if (requestId !== modelRequestRef.current) return;
      const message =
        error instanceof Error ? error.message : t("common:common.error");

      setRemoteModels([]);
      setModelFetchResult({
        status: "error",
        message: t("settings:settings.ai.fetchModelsFailed", {
          error: message,
        }),
      });
    } finally {
      if (requestId === modelRequestRef.current) setIsFetchingModels(false);
    }
  };

  const handleAddTag = () => {
    if (newTag.trim()) {
      const currentTags = aiConfig.presetTags || [];
      if (!currentTags.includes(newTag.trim())) {
        updateAIConfig({ presetTags: [...currentTags, newTag.trim()] });
        setNewTag("");
      }
    }
  };

  const handleRemoveTag = (indexToRemove: number) => {
    const currentTags = aiConfig.presetTags || [];
    updateAIConfig({
      presetTags: currentTags.filter((_, index) => index !== indexToRemove),
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddTag();
    }
  };

  return {
    aiConfig,
    localApiKey,
    apiKeyConfigured,
    localBaseUrl,
    localModel,
    modelSelectorOpen,
    isFetchingModels,
    remoteModels,
    modelFetchResult,
    isTesting,
    testResult,
    isAdvancedOpen,
    newTag,
    recommendedModels,
    isSwitchingProvider,
    setLocalApiKey,
    setLocalBaseUrl,
    setLocalModel,
    setModelSelectorOpen,
    setIsAdvancedOpen,
    setNewTag,
    updateAIConfig,
    onProviderChange: handleProviderChange,
    onSaveApiKey: handleSaveApiKey,
    onClearApiKey: handleClearApiKey,
    onSaveModel: handleSaveModel,
    onTestConnection: handleTestConnection,
    onFetchModels: handleFetchModels,
    onAddTag: handleAddTag,
    onRemoveTag: handleRemoveTag,
    onKeyDown: handleKeyDown,
  };
}
