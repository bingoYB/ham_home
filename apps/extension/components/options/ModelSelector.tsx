import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, cn, Input, Label, Popover, PopoverContent, PopoverTrigger } from "@hamhome/ui";
import { ChevronsUpDown, Loader2, RefreshCw } from "lucide-react";
import { ModelPickerList } from "./ModelPickerList";

interface ModelSelectorProps {
  value: string;
  remoteModels: string[];
  recommendedModels: string[];
  isFetchingModels: boolean;
  modelFetchResult: { status: "success" | "error"; message: string } | null;
  /** The text being typed. */
  onChange: (model: string) => void;
  /** A model picked from the list, or the typed text when the field loses focus. */
  onCommit: (model: string) => void;
  onFetchModels: () => void;
  placeholder?: string;
}

export function ModelSelector({
  value,
  remoteModels,
  recommendedModels,
  isFetchingModels,
  modelFetchResult,
  onChange,
  onCommit,
  onFetchModels,
  placeholder,
}: ModelSelectorProps) {
  const { t } = useTranslation(["common", "settings"]);
  const [open, setOpen] = useState(false);
  const isSelectingRef = useRef(false);

  const select = (model: string) => {
    isSelectingRef.current = true;
    onChange(model);
    onCommit(model);
    setOpen(false);
    setTimeout(() => {
      isSelectingRef.current = false;
    }, 200);
  };

  // Picking from the list blurs the field first: wait, so the typed text does not win over the pick.
  const commitTyped = (model: string) => {
    setTimeout(() => {
      if (!isSelectingRef.current) onCommit(model);
    }, 150);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="model" onClick={(e) => e.preventDefault()}>
          {t("settings:settings.ai.model")}
        </Label>
        <Button type="button" variant="outline" size="sm" onClick={onFetchModels} disabled={isFetchingModels}>
          {isFetchingModels ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          {isFetchingModels ? t("settings:settings.ai.fetchingModels") : t("settings:settings.ai.fetchModels")}
        </Button>
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <div className="relative">
            <Input
              id="model"
              placeholder={placeholder || t("settings:settings.ai.modelPlaceholder")}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onBlur={(e) => commitTyped(e.target.value)}
              className="pr-8"
            />
            <ChevronsUpDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50 pointer-events-none" />
          </div>
        </PopoverTrigger>
        <PopoverContent
          className="w-(--radix-popover-trigger-width) p-0"
          align="start"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <ModelPickerList
            remoteModels={remoteModels}
            recommendedModels={recommendedModels}
            selected={[value]}
            isFetchingModels={isFetchingModels}
            onSelect={select}
          />
        </PopoverContent>
      </Popover>
      {modelFetchResult && (
        <p
          className={cn(
            "text-xs mt-1",
            modelFetchResult.status === "error" ? "text-destructive" : "text-green-600",
          )}
        >
          {modelFetchResult.message}
        </p>
      )}
    </div>
  );
}
