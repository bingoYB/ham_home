import { useTranslation } from "react-i18next";
import {
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@hamhome/ui";
import type { AIEndpointItem } from "@/hooks/useAIEndpoints";
import type { AIModelChoice, AIScenario } from "@/types";

export interface AIScenarioRowProps {
  scenario: AIScenario;
  /** The endpoints to choose from, the default one first. */
  items: AIEndpointItem[];
  choice?: AIModelChoice;
  onChange: (choice: AIModelChoice | null) => void;
}

const DEFAULT_VALUE = "default";
/** Endpoint ids have no slash, so the first one ends the id. */
const toValue = (endpointId: string, model: string) => `${endpointId}/${model}`;
const fromValue = (value: string): AIModelChoice => {
  const end = value.indexOf("/");
  return { endpointId: value.slice(0, end), model: value.slice(end + 1) };
};

/** The model one feature runs on: a model of any endpoint, or the default. */
export function AIScenarioRow({ scenario, items, choice, onChange }: AIScenarioRowProps) {
  const { t } = useTranslation(["settings"]);
  const chosen = choice && items.find((item) => item.endpoint.id === choice.endpointId);
  const chosenModel = chosen?.models.find((model) => model === choice?.model) ?? chosen?.models[0];
  const id = `aiScenario-${scenario}`;

  return (
    <div className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1 sm:max-w-[55%]">
        <Label htmlFor={id}>{t(`settings:settings.ai.scenarios.items.${scenario}.label`)}</Label>
        <p className="text-xs text-muted-foreground">
          {t(`settings:settings.ai.scenarios.items.${scenario}.hint`)}
        </p>
        {chosen && !chosen.ready && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {t("settings:settings.ai.scenarios.notReady", { name: chosen.name })}
          </p>
        )}
      </div>
      <Select
        value={chosen && chosenModel ? toValue(chosen.endpoint.id, chosenModel) : DEFAULT_VALUE}
        onValueChange={(value) => onChange(value === DEFAULT_VALUE ? null : fromValue(value))}
      >
        <SelectTrigger id={id} className="w-full sm:w-72 sm:shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DEFAULT_VALUE}>{t("settings:settings.ai.scenarios.followDefault")}</SelectItem>
          {items.map((item) => (
            <SelectGroup key={item.endpoint.id}>
              <SelectLabel>{item.name}</SelectLabel>
              {item.models.map((model) => (
                <SelectItem key={model} value={toValue(item.endpoint.id, model)}>
                  {model}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
