import { useTranslation } from "react-i18next";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@hamhome/ui";
import { Plus } from "lucide-react";
import { MAX_AI_ENDPOINTS } from "@/lib/agent/ai-endpoints";
import { AI_PROVIDERS } from "@/lib/agent/provider-config";
import type { AIProvider } from "@/types";

export interface AddEndpointMenuProps {
  disabled: boolean;
  onAdd: (provider: AIProvider) => void;
}

/** Adds an endpoint: the provider is chosen first, because it cannot change later. */
export function AddEndpointMenu({ disabled, onAdd }: AddEndpointMenuProps) {
  const { t } = useTranslation(["settings"]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={disabled}
          title={disabled ? t("settings:settings.ai.endpoints.addLimit", { count: MAX_AI_ENDPOINTS }) : undefined}
        >
          <Plus className="mr-1 h-4 w-4" />
          {t("settings:settings.ai.endpoints.add")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {AI_PROVIDERS.map((provider) => (
          <DropdownMenuItem key={provider} onSelect={() => onAdd(provider)}>
            {t(`settings:settings.providers.${provider}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
