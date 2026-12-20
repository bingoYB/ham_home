import type { TaskRef } from "@pi-web-harness/protocol";
import { isAIConfigured } from "../ai-status";
import { getAgentClient } from "./agent-client";

/** Thrown before a task runs when no model with a usable key is set up. */
export class AINotConfiguredError extends Error {
  constructor() {
    super("请先在设置中配置 AI 服务和 API Key");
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
  if (!(await isAIConfigured())) throw new AINotConfiguredError();
  const run = getAgentClient().tasks.run as (
    task: TaskRef<TInput, TOutput>,
    input: TInput,
    options?: { signal?: AbortSignal },
  ) => Promise<{ output: TOutput }>;
  const { output } = await run(task, input, { signal });
  return output;
}
