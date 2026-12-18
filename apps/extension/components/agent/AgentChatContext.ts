import { createContext, useContext } from "react";
import type { AgentSource } from "@/lib/agent/agent-sources";
import type { AgentAvatarState } from "@/hooks/useAgentChatWindow";
import type { AgentModelStatus } from "@/hooks/useAgentModelStatus";

/**
 * What HamHome's slots inside the chat read from the window around it. The
 * chat draws its slots through portals, which React context crosses, so the
 * slots can stay components defined once.
 */
export interface AgentChatContextValue {
  avatarState: AgentAvatarState;
  modelStatus: AgentModelStatus;
  close: () => void;
  openSettings: () => void;
  copyLinks: (sources: readonly AgentSource[]) => Promise<boolean>;
}

const NOOP_CONTEXT: AgentChatContextValue = {
  avatarState: undefined,
  modelStatus: "loading",
  close: () => {},
  openSettings: () => {},
  copyLinks: async () => false,
};

export const AgentChatContext = createContext<AgentChatContextValue>(NOOP_CONTEXT);

export function useAgentChatContext(): AgentChatContextValue {
  return useContext(AgentChatContext);
}
