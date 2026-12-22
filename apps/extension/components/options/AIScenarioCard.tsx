import { useTranslation } from "react-i18next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@hamhome/ui";
import type { AIEndpointItem } from "@/hooks/useAIEndpoints";
import { AI_SCENARIOS } from "@/lib/agent/ai-endpoints";
import type { AIEndpointSettings, AIModelChoice, AIScenario } from "@/types";
import { AIScenarioRow } from "./AIScenarioRow";

export interface AIScenarioCardProps {
  items: AIEndpointItem[];
  scenarios: AIEndpointSettings["scenarios"];
  onChange: (scenario: AIScenario, choice: AIModelChoice | null) => void;
}

/** Which model each feature uses. With a single model there is nothing to choose, only how to get more. */
export function AIScenarioCard({ items, scenarios, onChange }: AIScenarioCardProps) {
  const { t } = useTranslation(["settings"]);
  const hasChoice = items.length > 1 || items[0].models.length > 1;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings:settings.ai.scenarios.title")}</CardTitle>
        <CardDescription>
          {hasChoice ? t("settings:settings.ai.scenarios.description") : t("settings:settings.ai.scenarios.empty")}
        </CardDescription>
      </CardHeader>
      {hasChoice && (
        <CardContent className="divide-y">
          {AI_SCENARIOS.map((scenario) => (
            <AIScenarioRow
              key={scenario}
              scenario={scenario}
              items={items}
              choice={scenarios[scenario]}
              onChange={(choice) => onChange(scenario, choice)}
            />
          ))}
        </CardContent>
      )}
    </Card>
  );
}
