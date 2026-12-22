import { useMemo } from "react";
import type { HarnessClient } from "@pi-web-harness/client";
import { useModels, type ChatFeatures } from "@pi-web-harness/ui-react";
import { AGENT_CHAT_FEATURES } from "@/components/agent/agent-chat-config";

export interface UseAgentChatFeaturesReturn {
  features: ChatFeatures;
}

/**
 * What the chat offers. The model picker shows once there is something to
 * choose: more than one model at the endpoints this device can use.
 *
 * Example:
 * ```tsx
 * const { features } = useAgentChatFeatures(client);
 * <Chat client={client} features={features} />;
 * ```
 */
export function useAgentChatFeatures(client: HarnessClient): UseAgentChatFeaturesReturn {
  const { models } = useModels(client);
  const modelPicker = models.length > 1;
  const features = useMemo(() => ({ ...AGENT_CHAT_FEATURES, modelPicker }), [modelPicker]);
  return { features };
}
