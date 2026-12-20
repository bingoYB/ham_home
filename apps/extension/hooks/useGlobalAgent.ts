import type { HarnessClient } from "@pi-web-harness/client";
import type { AgentSource } from "@/lib/agent/agent-sources";
import { useAgentAnswerSources } from "./useAgentAnswerSources";
import { useAgentChatActions, type UseAgentChatActionsReturn } from "./useAgentChatActions";
import { useAgentChatWindow, type UseAgentChatWindowReturn } from "./useAgentChatWindow";
import { useAgentClient } from "./useAgentClient";

export interface UseGlobalAgentReturn
  extends UseAgentChatWindowReturn,
    UseAgentChatActionsReturn {
  /** Null while the chat is not active in a web page. */
  client: HarnessClient | null;
  /** The bookmarks the latest answer of the session on screen is based on. */
  sources: AgentSource[];
}

/**
 * Everything HamHome's assistant window needs: the harness client, the
 * window's state, the latest answer's sources and the chip actions. Call it
 * where the sources are needed too, such as the in-page bookmark panel, and
 * hand the result to `AgentChatPanel`.
 *
 * Example:
 * ```tsx
 * const agent = useGlobalAgent({ active: isPanelOpen });
 * <AgentChatPanel agent={agent} inline />;
 * ```
 */
export function useGlobalAgent(options: { active?: boolean } = {}): UseGlobalAgentReturn {
  const { client } = useAgentClient(options.active ?? true);
  const chatWindow = useAgentChatWindow();
  const { sources } = useAgentAnswerSources(client, chatWindow.chatState.sessionId);
  const actions = useAgentChatActions({ onNavigate: chatWindow.close });

  return { ...chatWindow, ...actions, client, sources };
}
