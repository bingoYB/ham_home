import { useGlobalAgent } from "@/hooks/useGlobalAgent";
import { AgentChatPanel } from "./AgentChatPanel";

/**
 * The assistant in the app page: the launcher bar in the bottom right corner,
 * opening HamHome's chat window. For a place that also needs the latest
 * answer's sources, call `useGlobalAgent` there and render `AgentChatPanel`.
 */
export function GlobalAgentLauncher() {
  const agent = useGlobalAgent();
  return <AgentChatPanel agent={agent} />;
}
