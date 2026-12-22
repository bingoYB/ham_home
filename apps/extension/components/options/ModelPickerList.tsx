import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  cn,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@hamhome/ui";
import { Check, Loader2, Plus } from "lucide-react";

export interface ModelPickerListProps {
  /** Models the endpoint listed. */
  remoteModels: string[];
  /** Preset models of the provider. */
  recommendedModels: string[];
  /** Models shown with a check mark. */
  selected: string[];
  isFetchingModels: boolean;
  /** Offers the searched text as a model of its own when nothing listed has that name. */
  allowCustom?: boolean;
  onSelect: (model: string) => void;
}

/** A searchable list of models, for a popover. */
export function ModelPickerList({
  remoteModels,
  recommendedModels,
  selected,
  isFetchingModels,
  allowCustom = false,
  onSelect,
}: ModelPickerListProps) {
  const { t } = useTranslation(["settings"]);
  const [search, setSearch] = useState("");
  const typed = search.trim();
  const isListed = remoteModels.includes(typed) || recommendedModels.includes(typed);
  const groups = [
    { heading: t("settings:settings.ai.remoteModels"), models: remoteModels },
    { heading: t("settings:settings.ai.recommendedModels"), models: recommendedModels },
  ].filter((group) => group.models.length > 0);

  return (
    <Command>
      <CommandInput
        placeholder={t("settings:settings.ai.searchModelsPlaceholder")}
        value={search}
        onValueChange={setSearch}
      />
      <CommandList>
        <CommandEmpty>{t("settings:settings.ai.modelListEmpty")}</CommandEmpty>
        {isFetchingModels && (
          <CommandGroup>
            <CommandItem disabled>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {t("settings:settings.ai.fetchingModels")}
            </CommandItem>
          </CommandGroup>
        )}
        {allowCustom && typed && !isListed && (
          <CommandGroup>
            <CommandItem value={typed} onSelect={() => onSelect(typed)}>
              <Plus className="mr-2 h-4 w-4" />
              {t("settings:settings.ai.useCustomModel", { model: typed })}
            </CommandItem>
          </CommandGroup>
        )}
        {groups.map((group, index) => (
          <div key={group.heading}>
            {index > 0 && <CommandSeparator />}
            <CommandGroup heading={group.heading}>
              {group.models.map((model) => (
                <CommandItem key={model} value={model} onSelect={() => onSelect(model)}>
                  <Check
                    className={cn("mr-2 h-4 w-4", selected.includes(model) ? "opacity-100" : "opacity-0")}
                  />
                  {model}
                </CommandItem>
              ))}
            </CommandGroup>
          </div>
        ))}
      </CommandList>
    </Command>
  );
}
