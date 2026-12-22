import { useTranslation } from "react-i18next";
import { Button, Input, Label } from "@hamhome/ui";
import type { AIProvider } from "@/types";

export interface AIKeyFieldProps {
  provider: AIProvider;
  /** The key being typed. */
  value: string;
  /** Whether this device already holds a key for the endpoint. */
  configured: boolean;
  onChange: (value: string) => void;
  /** Moves the typed key into the device's key store. */
  onSave: () => void;
  onClear: () => void;
}

/**
 * An AI endpoint's API key: write-only. A saved key is never shown again,
 * only that one is saved; it stays on this device and does not sync.
 */
export function AIKeyField({ provider, value, configured, onChange, onSave, onClear }: AIKeyFieldProps) {
  const { t } = useTranslation(["settings"]);
  const placeholder =
    provider === "ollama"
      ? t("settings:settings.ai.noApiKeyNeeded")
      : configured
        ? t("settings:settings.ai.apiKeySaved")
        : "sk-...";

  return (
    <div className="space-y-2">
      <Label htmlFor="aiApiKey">{t("settings:settings.ai.apiKey")}</Label>
      <div className="flex gap-2">
        <Input
          id="aiApiKey"
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onSave}
          placeholder={placeholder}
          data-testid="ai-api-key"
        />
        {configured && !value && (
          <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={onClear}>
            {t("settings:settings.ai.clearApiKey")}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t("settings:settings.ai.apiKeyLocalOnly")}</p>
    </div>
  );
}
