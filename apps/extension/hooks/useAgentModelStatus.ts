import { useEffect, useState } from "react";
import { getAIStatus, watchAIStatus, type AIStatus } from "@/lib/agent/ai-status";

export type AgentModelStatus = "loading" | "ready" | "missing";

export interface UseAgentModelStatusReturn {
  /**
   * `missing` when this device cannot run the assistant yet: no default model,
   * or no key for a provider that needs one.
   */
  modelStatus: AgentModelStatus;
}

const statusOf = (status: AIStatus): AgentModelStatus => (status.configured ? "ready" : "missing");

/**
 * Whether the assistant has a model to run on, so that the chat can send the
 * user to the AI settings instead of failing the first message. Follows the
 * status the background keeps (`local:aiStatus`), as the save flows do.
 *
 * Example:
 * ```ts
 * const { modelStatus } = useAgentModelStatus();
 * ```
 */
export function useAgentModelStatus(): UseAgentModelStatusReturn {
  const [modelStatus, setModelStatus] = useState<AgentModelStatus>("loading");

  useEffect(() => {
    let active = true;
    void getAIStatus().then((status) => {
      if (active) setModelStatus(statusOf(status));
    });
    const stop = watchAIStatus((status) => setModelStatus(statusOf(status)));
    return () => {
      active = false;
      stop();
    };
  }, []);

  return { modelStatus };
}
