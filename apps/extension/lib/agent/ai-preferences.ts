import { configStorage } from "@/lib/storage";
import type { AIConfig, AIEndpoint, AIScenario, Language } from "@/types";
import { resolveScenarioModel } from "./ai-endpoints";

/** The AI preferences a task needs, read where the task is started. */
export interface AIPreferences {
  language: Language;
  temperature?: number;
  presetTags?: string[];
  smallModelMode: boolean;
  /** The endpoint the scenario runs on. */
  endpoint: AIEndpoint;
  config: AIConfig;
}

/**
 * The UI language wins over the AI config's own language, as before.
 * Small-model mode is the setting of the endpoint the scenario runs on.
 *
 * Example:
 * ```ts
 * const { language, temperature } = await readAIPreferences("batch");
 * ```
 */
export async function readAIPreferences(scenario?: AIScenario): Promise<AIPreferences> {
  const [config, endpoints, settings] = await Promise.all([
    configStorage.getAIConfig(),
    configStorage.getAIEndpoints(),
    configStorage.getSettings(),
  ]);
  const { endpoint } = resolveScenarioModel(scenario, config, endpoints);
  return {
    language: settings.language || config.language || "zh",
    temperature: config.temperature,
    presetTags: config.presetTags,
    smallModelMode: endpoint.smallModelMode === true,
    endpoint,
    config,
  };
}
