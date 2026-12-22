import type { TaskRef } from "@pi-web-harness/protocol";
import { configStorage } from "@/lib/storage/config-storage";
import type { Language } from "@/types";
import { getAIStatus, getScenarioStatus, type AIModelStatus } from "../ai-status";
import { getTaskScenario } from "../task-scenarios";
import { getAgentClient } from "./agent-client";

function describeMissingModel(language: Language, endpointName?: string): string {
  if (language === "zh") {
    return endpointName
      ? `AI 端点「${endpointName}」在这台设备上还不能用，请在设置中检查它的地址和 API Key`
      : "请先在设置中配置 AI 服务和 API Key";
  }
  return endpointName
    ? `The AI endpoint "${endpointName}" cannot be used on this device yet. Check its address and API key in the settings.`
    : "Set up an AI service and its API key in the settings first.";
}

/**
 * Thrown before a task runs when its model cannot answer on this device. When
 * the user chose that model for the feature, the message names its endpoint:
 * another one may be set up and working.
 */
export class AINotConfiguredError extends Error {
  constructor(language: Language, chosen?: AIModelStatus) {
    super(describeMissingModel(language, chosen?.name));
    this.name = "AINotConfiguredError";
  }
}

/**
 * Run a harness task from wherever this code runs (background, extension page
 * or content script) and resolve to its checked output.
 *
 * Example:
 * ```ts
 * const { translatedText } = await runAgentTask(translateTextTask, { text, targetLang: "en" });
 * ```
 */
export async function runAgentTask<TInput, TOutput>(
  task: TaskRef<TInput, TOutput>,
  input: TInput,
  signal?: AbortSignal,
): Promise<TOutput> {
  signal?.throwIfAborted();
  const status = await getAIStatus();
  const model = getScenarioStatus(status, getTaskScenario(task.name, input));
  if (!model.configured) {
    const { language } = await configStorage.getSettings();
    throw new AINotConfiguredError(language, model === status ? undefined : model);
  }
  const run = getAgentClient().tasks.run as (
    task: TaskRef<TInput, TOutput>,
    input: TInput,
    options?: { signal?: AbortSignal },
  ) => Promise<{ output: TOutput }>;
  const { output } = await run(task, input, { signal });
  return output;
}
