import { useTranslation } from "react-i18next";
import { Input, Label } from "@hamhome/ui";
import { useAIEndpointForm } from "@/hooks/useAIEndpointForm";
import type { AIEndpointItem } from "@/hooks/useAIEndpoints";
import { getDefaultBaseUrl } from "@/lib/agent/provider-config";
import { AdvancedSettings } from "./AdvancedSettings";
import { AIConnectionTest } from "./AIConnectionTest";
import { AIExtraModels } from "./AIExtraModels";
import { AIKeyField } from "./AIKeyField";
import { ModelSelector } from "./ModelSelector";
import { ProviderSelect } from "./ProviderSelect";

export interface AIEndpointFormProps {
  item: AIEndpointItem;
  /** Whether it is the only endpoint. That one can change its provider; one of several has a name instead. */
  isOnly: boolean;
}

/** The settings of one endpoint. Each field saves when it loses focus. */
export function AIEndpointForm({ item, isOnly }: AIEndpointFormProps) {
  const { t } = useTranslation(["settings"]);
  const { endpoint } = item;
  const form = useAIEndpointForm(item);

  return (
    <fieldset disabled={form.isBusy} className="min-w-0 space-y-6">
      {isOnly ? (
        <ProviderSelect
          value={endpoint.provider}
          onChange={(provider) => void form.changeProvider(provider)}
          disabled={form.isBusy}
        />
      ) : (
        <div className="space-y-2">
          <Label htmlFor="endpointName">{t("settings:settings.ai.endpoints.name")}</Label>
          <Input
            id="endpointName"
            value={form.name}
            maxLength={40}
            placeholder={t(`settings:settings.providers.${endpoint.provider}`)}
            onChange={(e) => form.setName(e.target.value)}
            onBlur={() => void form.save({ name: form.name.trim() || undefined })}
          />
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <AIKeyField
          provider={endpoint.provider}
          value={form.apiKey}
          configured={item.hasKey}
          onChange={form.setApiKey}
          onSave={() => void form.saveApiKey()}
          onClear={() => void form.clearApiKey()}
        />
        <div className="space-y-2">
          <Label htmlFor="baseUrl">{t("settings:settings.ai.baseUrl")}</Label>
          <Input
            id="baseUrl"
            type="url"
            value={form.baseUrl}
            onChange={(e) => form.setBaseUrl(e.target.value)}
            onBlur={() => void form.save({ baseUrl: form.baseUrl })}
            placeholder={getDefaultBaseUrl(endpoint.provider) || "https://api.openai.com/v1"}
          />
        </div>
      </div>

      <ModelSelector
        value={form.model}
        remoteModels={form.remoteModels}
        recommendedModels={form.recommendedModels}
        isFetchingModels={form.isFetchingModels}
        modelFetchResult={form.fetchResult}
        onChange={form.setModel}
        onCommit={(model) => void form.save({ model })}
        onFetchModels={() => void form.fetchModels()}
      />

      <AIExtraModels
        ownModel={form.model.trim()}
        models={form.extraModels}
        remoteModels={form.remoteModels}
        recommendedModels={form.recommendedModels}
        isFetchingModels={form.isFetchingModels}
        canAdd={form.canAddModel}
        onToggle={form.toggleModel}
      />

      <AIConnectionTest
        isTesting={form.isTesting}
        testResult={form.testResult}
        onTest={() => void form.testConnection()}
        disabled={!item.ready && !form.apiKey.trim()}
      />

      <AdvancedSettings endpoint={endpoint} onUpdate={(updates) => void form.save(updates)} />
    </fieldset>
  );
}
