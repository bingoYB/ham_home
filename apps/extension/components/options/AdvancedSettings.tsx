import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Label,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@hamhome/ui";
import type { AIEndpoint } from "@/types";
import { SettingSwitch } from "./SettingSwitch";

export interface AdvancedSettingsProps {
  endpoint: AIEndpoint;
  onUpdate: (updates: Pick<AIEndpoint, "apiMode" | "smallModelMode">) => void;
}

/** The rarely changed settings of one endpoint. */
export function AdvancedSettings({ endpoint, onUpdate }: AdvancedSettingsProps) {
  const { t } = useTranslation(["common", "settings"]);
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className="pt-4 border-t">
      <div className="flex items-center justify-between">
        <Label className="text-base font-semibold">{t("settings:settings.ai.advanced")}</Label>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm">
            {isOpen ? t("common:common.hide") : t("common:common.show")}
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="space-y-4 pt-4">
        {endpoint.provider === "openai" && (
          <div className="space-y-2 md:w-1/2">
            <Label htmlFor="apiMode">{t("settings:settings.ai.apiMode")}</Label>
            <Select
              value={endpoint.apiMode || "default"}
              onValueChange={(value) =>
                onUpdate({ apiMode: value === "default" ? undefined : (value as "chat" | "responses") })
              }
            >
              <SelectTrigger id="apiMode">
                <SelectValue placeholder={t("settings:settings.ai.apiModeDefault")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">{t("settings:settings.ai.apiModeDefault")}</SelectItem>
                <SelectItem value="chat">{t("settings:settings.ai.apiModeChat")}</SelectItem>
                <SelectItem value="responses">{t("settings:settings.ai.apiModeResponses")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
        <SettingSwitch
          id="smallModelMode"
          label={t("settings:settings.ai.smallModelMode")}
          hint={t("settings:settings.ai.smallModelModeHint")}
          checked={endpoint.smallModelMode === true}
          onChange={(checked) => onUpdate({ smallModelMode: checked })}
        />
      </CollapsibleContent>
    </Collapsible>
  );
}
