import type { AIScenario } from "@/types";

/** A model AI features use, and whether it can answer on this device. */
export interface AIModelStatus {
  /** It has an address, and a key when its endpoint needs one. */
  configured: boolean;
  /** The id of its endpoint. */
  providerId?: string;
  /** The name its endpoint is shown with. */
  name?: string;
  modelId?: string;
  /** The address the harness sends its requests to. */
  endpoint?: string;
}

/**
 * Whether AI features can run on this device: the default model, and the
 * model of each scenario that has one of its own. The background keeps it
 * current from the harness, so pages and content scripts can check it with
 * one storage read, without connecting to the harness.
 */
export interface AIStatus extends AIModelStatus {
  scenarios?: Partial<Record<AIScenario, AIModelStatus>>;
}

const aiStatusItem = storage.defineItem<AIStatus>("local:aiStatus", {
  fallback: { configured: false },
});

/** The status of the model a scenario runs on; without a scenario, of the default one. */
export function getScenarioStatus(status: AIStatus, scenario?: AIScenario): AIModelStatus {
  return (scenario && status.scenarios?.[scenario]) || status;
}

/**
 * Example:
 * ```ts
 * if (!(await isAIConfigured("save"))) showSetupHint();
 * ```
 */
export async function isAIConfigured(scenario?: AIScenario): Promise<boolean> {
  return getScenarioStatus(await aiStatusItem.getValue(), scenario).configured;
}

export function getAIStatus(): Promise<AIStatus> {
  return aiStatusItem.getValue();
}

/** Written by the background only. */
export async function setAIStatus(status: AIStatus): Promise<void> {
  await aiStatusItem.setValue(status);
}

export function watchAIStatus(callback: (status: AIStatus) => void): () => void {
  return aiStatusItem.watch((value) => callback(value ?? { configured: false }));
}
