import type { AIScenario } from "@/types";

/** The scenario of each task that only ever serves one. Tasks not listed run on the default model. */
const TASK_SCENARIOS: Readonly<Partial<Record<string, AIScenario>>> = {
  analyzeImageClip: "vision",
  analyzeHighlightClip: "save",
  translateText: "save",
  suggestTabTriage: "tabs",
  suggestTabGroup: "tabs",
};

/** Input of a task that serves several scenarios and is told which one: bookmark analysis. */
export interface ScenarioTaskInput {
  scenario?: AIScenario;
}

/**
 * The scenario one task invocation belongs to, which decides its model.
 *
 * Example:
 * ```ts
 * getTaskScenario("analyzeBookmark", { scenario: "batch" }); // "batch"
 * getTaskScenario("translateText", { text: "Hi" }); // "save"
 * ```
 */
export function getTaskScenario(name: string, input: unknown): AIScenario | undefined {
  return (input as ScenarioTaskInput | null | undefined)?.scenario ?? TASK_SCENARIOS[name];
}
