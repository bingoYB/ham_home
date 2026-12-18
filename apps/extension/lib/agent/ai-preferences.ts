import { configStorage } from "@/lib/storage";
import type { AIConfig, Language } from "@/types";

/** The AI preferences a task needs, read where the task is started. */
export interface AIPreferences {
  language: Language;
  temperature?: number;
  presetTags?: string[];
  smallModelMode: boolean;
  config: AIConfig;
}

/**
 * The UI language wins over the AI config's own language, as before.
 *
 * Example:
 * ```ts
 * const { language, temperature } = await readAIPreferences();
 * ```
 */
export async function readAIPreferences(): Promise<AIPreferences> {
  const [config, settings] = await Promise.all([
    configStorage.getAIConfig(),
    configStorage.getSettings(),
  ]);
  return {
    language: settings.language || config.language || "zh",
    temperature: config.temperature,
    presetTags: config.presetTags,
    smallModelMode: config.smallModelMode === true,
    config,
  };
}
