import { useTranslation } from "react-i18next";
import { Badge, Button, Label, Popover, PopoverContent, PopoverTrigger } from "@hamhome/ui";
import { Plus, X } from "lucide-react";
import { ModelPickerList } from "./ModelPickerList";

export interface AIExtraModelsProps {
  /** The endpoint's own model, which is not offered again. */
  ownModel: string;
  /** Its other models. */
  models: string[];
  remoteModels: string[];
  recommendedModels: string[];
  isFetchingModels: boolean;
  canAdd: boolean;
  /** Adds the model, or removes it when it is in `models`. */
  onToggle: (model: string) => void;
}

/** More models of one endpoint, for features and the chat to choose from. */
export function AIExtraModels({
  ownModel,
  models,
  remoteModels,
  recommendedModels,
  isFetchingModels,
  canAdd,
  onToggle,
}: AIExtraModelsProps) {
  const { t } = useTranslation(["settings"]);
  const others = (list: string[]) => list.filter((model) => model !== ownModel);

  return (
    <div className="space-y-2">
      <Label>{t("settings:settings.ai.endpoints.extraModels")}</Label>
      <div className="flex flex-wrap items-center gap-2">
        {models.map((model) => (
          <Badge key={model} variant="secondary" className="max-w-full gap-1 pr-1 font-normal">
            <span className="truncate">{model}</span>
            <button
              type="button"
              className="rounded-sm p-0.5 hover:bg-foreground/10"
              aria-label={t("settings:settings.ai.endpoints.removeModel", { model })}
              onClick={() => onToggle(model)}
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={!canAdd}>
              <Plus className="mr-1 h-3 w-3" />
              {t("settings:settings.ai.endpoints.addModel")}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80 p-0" align="start">
            <ModelPickerList
              remoteModels={others(remoteModels)}
              recommendedModels={others(recommendedModels)}
              selected={models}
              isFetchingModels={isFetchingModels}
              allowCustom
              onSelect={onToggle}
            />
          </PopoverContent>
        </Popover>
      </div>
      <p className="text-xs text-muted-foreground">{t("settings:settings.ai.endpoints.extraModelsHint")}</p>
    </div>
  );
}
