import { useTranslation } from "react-i18next";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Label,
} from "@hamhome/ui";
import { AI_PROVIDERS } from "@/lib/agent/provider-config";
import type { AIProvider } from "@/types";

interface ProviderSelectProps {
  value: AIProvider;
  onChange: (value: AIProvider) => void;
  disabled?: boolean;
}

export function ProviderSelect({ value, onChange, disabled }: ProviderSelectProps) {
  const { t } = useTranslation(["common", "settings"]);

  return (
    <div className="space-y-2">
      <Label htmlFor="provider">{t("settings:settings.ai.provider")}</Label>
      <Select value={value} onValueChange={(val: AIProvider) => onChange(val)} disabled={disabled}>
        <SelectTrigger id="provider" aria-describedby="providerConnectionHint">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {AI_PROVIDERS.map((provider) => (
            <SelectItem key={provider} value={provider}>
              {t(`settings:settings.providers.${provider}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p id="providerConnectionHint" className="text-xs text-muted-foreground">
        {t("settings:settings.ai.providerConnectionHint")}
      </p>
    </div>
  );
}
