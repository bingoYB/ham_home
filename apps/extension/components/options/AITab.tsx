import { useTranslation } from "react-i18next";
import { Label, Switch } from "@hamhome/ui";
import type { UseAIConfigReturn } from "@/hooks/useAIConfig";
import type { UseAIEndpointsReturn } from "@/hooks/useAIEndpoints";
import { AIEndpointsCard } from "./AIEndpointsCard";
import { AIPreferencesCard } from "./AIPreferencesCard";
import { AIScenarioCard } from "./AIScenarioCard";
import { EmbeddingConfigCard } from "./EmbeddingConfig";
import type { EmbeddingConfig } from "@/types";
import type { VectorStoreStats } from "@/lib/storage/vector-store";
import type { QueueProgress } from "@/lib/embedding/embedding-queue";

interface AITabProps {
  aiSettings: UseAIConfigReturn;
  aiEndpoints: UseAIEndpointsReturn;
  embeddingConfig: EmbeddingConfig;
  vectorStats: VectorStoreStats | null;
  isLoadingStats: boolean;
  isRebuilding: boolean;
  rebuildProgress: QueueProgress | null;
  isClearing: boolean;
  showFullRebuildDialog: boolean;
  showClearVectorsDialog: boolean;
  localEmbeddingApiKey: string;
  localEmbeddingBaseUrl: string;
  localEmbeddingModel: string;
  isEmbeddingTesting: boolean;
  embeddingTestResult: { status: "success" | "error"; message: string } | null;
  setShowFullRebuildDialog: (val: boolean) => void;
  setShowClearVectorsDialog: (val: boolean) => void;
  setLocalEmbeddingApiKey: (val: string) => void;
  setLocalEmbeddingBaseUrl: (val: string) => void;
  setLocalEmbeddingModel: (val: string) => void;
  updateEmbeddingConfig: (updates: Partial<EmbeddingConfig>) => void;
  onTestEmbeddingConnection: () => void;
  onIncrementalRebuild: () => void;
  onFullRebuild: () => void;
  onClearVectors: () => void;
  formatBytes: (bytes: number) => string;
}

export function AITab({
  aiSettings,
  aiEndpoints,
  embeddingConfig,
  vectorStats,
  isLoadingStats,
  isRebuilding,
  rebuildProgress,
  isClearing,
  showFullRebuildDialog,
  showClearVectorsDialog,
  localEmbeddingApiKey,
  localEmbeddingBaseUrl,
  localEmbeddingModel,
  isEmbeddingTesting,
  embeddingTestResult,
  setShowFullRebuildDialog,
  setShowClearVectorsDialog,
  setLocalEmbeddingApiKey,
  setLocalEmbeddingBaseUrl,
  setLocalEmbeddingModel,
  updateEmbeddingConfig,
  onTestEmbeddingConnection,
  onIncrementalRebuild,
  onFullRebuild,
  onClearVectors,
  formatBytes,
}: AITabProps) {
  const { t } = useTranslation(["settings"]);

  return (
    <div className="space-y-6">
      <AIEndpointsCard {...aiEndpoints} />

      <AIScenarioCard
        items={aiEndpoints.items}
        scenarios={aiEndpoints.scenarios}
        onChange={(scenario, choice) => void aiEndpoints.setScenarioModel(scenario, choice)}
      />

      <AIPreferencesCard settings={aiSettings} />

      <div className="flex items-center justify-between">
        <Label className="text-base font-semibold">{t("settings:settings.ai.embedding.enabled")}</Label>
        <Switch
          checked={embeddingConfig.enabled}
          onCheckedChange={(checked) => updateEmbeddingConfig({ enabled: checked })}
        />
      </div>

      <EmbeddingConfigCard
        embeddingConfig={embeddingConfig}
        localEmbeddingApiKey={localEmbeddingApiKey}
        localEmbeddingBaseUrl={localEmbeddingBaseUrl}
        localEmbeddingModel={localEmbeddingModel}
        embeddingTestResult={embeddingTestResult}
        isEmbeddingTesting={isEmbeddingTesting}
        vectorStats={vectorStats}
        isLoadingStats={isLoadingStats}
        isRebuilding={isRebuilding}
        rebuildProgress={rebuildProgress}
        isClearing={isClearing}
        showFullRebuildDialog={showFullRebuildDialog}
        showClearVectorsDialog={showClearVectorsDialog}
        setLocalEmbeddingApiKey={setLocalEmbeddingApiKey}
        setLocalEmbeddingBaseUrl={setLocalEmbeddingBaseUrl}
        setLocalEmbeddingModel={setLocalEmbeddingModel}
        setShowFullRebuildDialog={setShowFullRebuildDialog}
        setShowClearVectorsDialog={setShowClearVectorsDialog}
        updateEmbeddingConfig={updateEmbeddingConfig}
        onTestEmbeddingConnection={onTestEmbeddingConnection}
        onIncrementalRebuild={onIncrementalRebuild}
        onFullRebuild={onFullRebuild}
        onClearVectors={onClearVectors}
        formatBytes={formatBytes}
      />
    </div>
  );
}
