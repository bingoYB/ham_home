import { useTranslation } from "react-i18next";
import { Badge, Button, cn, Collapsible, CollapsibleContent, CollapsibleTrigger } from "@hamhome/ui";
import { ChevronDown } from "lucide-react";
import type { AIEndpointItem } from "@/hooks/useAIEndpoints";
import { getEndpointHost } from "@/lib/agent/ai-endpoints";
import { AIEndpointForm } from "./AIEndpointForm";

export interface AIEndpointRowProps {
  item: AIEndpointItem;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSetDefault: () => void;
  onDelete: () => void;
}

/** One of several endpoints: a summary that opens into its form. */
export function AIEndpointRow({ item, isOpen, onOpenChange, onSetDefault, onDelete }: AIEndpointRowProps) {
  const { t } = useTranslation(["settings"]);

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={onOpenChange}
      className="rounded-lg border"
      data-testid="ai-endpoint"
      data-endpoint-id={item.endpoint.id}
    >
      <CollapsibleTrigger className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left hover:bg-muted/50">
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium">{item.name}</span>
            {item.isDefault && <Badge variant="secondary">{t("settings:settings.ai.endpoints.default")}</Badge>}
            {!item.ready && (
              <Badge className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                {t("settings:settings.ai.endpoints.keyMissing")}
              </Badge>
            )}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {[item.models.join(", "), getEndpointHost(item.endpoint)].filter(Boolean).join(" · ")}
          </span>
        </span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-6 border-t p-4">
        <AIEndpointForm item={item} isOnly={false} />
        <div className="flex flex-wrap items-center gap-2 border-t pt-4">
          {item.isDefault ? (
            <p className="text-xs text-muted-foreground">{t("settings:settings.ai.endpoints.defaultHint")}</p>
          ) : (
            <>
              <Button type="button" variant="outline" size="sm" onClick={onSetDefault}>
                {t("settings:settings.ai.endpoints.setDefault")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={onDelete}
              >
                {t("settings:settings.ai.endpoints.delete")}
              </Button>
            </>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
