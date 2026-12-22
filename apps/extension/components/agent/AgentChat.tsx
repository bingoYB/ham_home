import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { HarnessClient } from "@pi-web-harness/client";
import { Chat, type ChatSuggestion, type Labels } from "@pi-web-harness/ui-react";
import { useAgentChatFeatures } from "@/hooks/useAgentChatFeatures";
import { useAgentModelStatus } from "@/hooks/useAgentModelStatus";
import { useDarkAncestor } from "@/hooks/useDarkAncestor";
import type { UseGlobalAgentReturn } from "@/hooks/useGlobalAgent";
import { AgentChatContext, type AgentChatContextValue } from "./AgentChatContext";
import { AGENT_CHAT_RENDERERS, AGENT_CHAT_SLOTS, AGENT_CHAT_STYLES } from "./AgentChatSlots";
import {
  AGENT_CHAT_TOKENS,
  buildAgentChips,
  toChatLocale,
} from "./agent-chat-config";

export interface AgentChatProps {
  agent: UseGlobalAgentReturn;
  client: HarnessClient;
  className?: string;
}

/**
 * The harness chat with HamHome's language, theme, slots and approval card.
 * It fills the element it is in, which needs a height.
 */
export function AgentChat({ agent, client, className }: AgentChatProps) {
  const { t, i18n } = useTranslation("ai");
  const { dark, ref } = useDarkAncestor();
  const { modelStatus } = useAgentModelStatus();
  const { features } = useAgentChatFeatures(client);
  const { avatarState, close, openSettings, copyLinks } = agent;

  const labels = useMemo<Partial<Labels>>(
    () => ({
      "chat.title": t("agent.title"),
      "chat.label": t("agent.title"),
      "composer.placeholder": t("agent.placeholder"),
    }),
    [t],
  );
  const suggestions = useMemo<ChatSuggestion[]>(
    () =>
      buildAgentChips(t).map((chip) =>
        chip.action === "openSettings"
          ? { label: chip.label, onSelect: openSettings }
          : { label: chip.label, text: chip.text },
      ),
    [t, openSettings],
  );
  const context = useMemo<AgentChatContextValue>(
    () => ({ avatarState, modelStatus, close, openSettings, copyLinks }),
    [avatarState, modelStatus, close, openSettings, copyLinks],
  );

  return (
    <AgentChatContext.Provider value={context}>
      <div ref={ref} className={className} onFocus={agent.onFocus} onBlur={agent.onBlur}>
        <Chat
          ref={agent.chatRef}
          client={client}
          layout="inline"
          className="block h-full"
          locale={toChatLocale(i18n.language)}
          theme={dark ? "dark" : "light"}
          tokens={AGENT_CHAT_TOKENS}
          features={features}
          labels={labels}
          slots={AGENT_CHAT_SLOTS}
          renderers={AGENT_CHAT_RENDERERS}
          styles={AGENT_CHAT_STYLES}
          suggestions={suggestions}
          onStateChange={agent.onStateChange}
        />
      </div>
    </AgentChatContext.Provider>
  );
}
