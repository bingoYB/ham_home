import { useTranslation } from "react-i18next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@hamhome/ui";
import type { UseAIConfigReturn } from "@/hooks/useAIConfig";
import { PresetTags } from "./PresetTags";
import { SettingSwitch } from "./SettingSwitch";

export interface AIPreferencesCardProps {
  settings: UseAIConfigReturn;
}

/** The AI settings every endpoint shares. */
export function AIPreferencesCard({ settings }: AIPreferencesCardProps) {
  const { t } = useTranslation(["settings"]);
  const { aiConfig, newTag, setNewTag, updateAIConfig, onAddTag, onRemoveTag, onKeyDown } = settings;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings:settings.ai.preferences.title")}</CardTitle>
        <CardDescription>{t("settings:settings.ai.preferences.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <SettingSwitch
          id="enableImageAnalysis"
          label={t("settings:settings.ai.enableImageAnalysis")}
          hint={t("settings:settings.ai.enableImageAnalysisHint")}
          checked={aiConfig.enableImageAnalysis !== false}
          onChange={(checked) => void updateAIConfig({ enableImageAnalysis: checked })}
        />
        <div className="space-y-2 md:w-1/2">
          <Label htmlFor="temperature">{t("settings:settings.ai.temperature")}</Label>
          <Input
            id="temperature"
            type="number"
            step="0.1"
            min="0"
            max="2"
            value={aiConfig.temperature}
            onChange={(e) => void updateAIConfig({ temperature: parseFloat(e.target.value) })}
          />
        </div>
        <PresetTags
          tags={aiConfig.presetTags || []}
          newTag={newTag}
          onNewTagChange={setNewTag}
          onAdd={onAddTag}
          onRemove={onRemoveTag}
          onKeyDown={onKeyDown}
        />
      </CardContent>
    </Card>
  );
}
