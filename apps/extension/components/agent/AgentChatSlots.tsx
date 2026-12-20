/**
 * HamHome's content in the chat's fixed places. Defined once at module level,
 * so the chat keeps what it drew; what changes comes from AgentChatContext.
 */
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import type { AnswerSlotProps, ChatSlots, PartRenderers } from "@pi-web-harness/ui-react";
import { sourcesOfTurn } from "@/lib/agent/agent-sources";
import { AgentAnswerSources } from "./AgentAnswerSources";
import { AgentApprovalCard } from "./AgentApprovalCard";
import { AgentAvatar } from "./AgentAvatar";
import { useAgentChatContext } from "./AgentChatContext";
import { AgentChips } from "./AgentChips";
import { buildAgentChips } from "./agent-chat-config";
import slotCss from "./agent-chat-slots.css?inline";

/** The avatar, and the close button of HamHome's window. */
function AgentHeaderActions() {
  const { t } = useTranslation("ai");
  const { avatarState, close } = useAgentChatContext();
  return (
    <div className="flex items-center gap-1">
      <AgentAvatar state={avatarState} sizePx={28} />
      <button
        type="button"
        onClick={close}
        title={t("agent.close")}
        aria-label={t("agent.close")}
        className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** A new conversation: the large avatar, what it can do, or how to set up a model. */
function AgentEmptyState() {
  const { t } = useTranslation("ai");
  const { avatarState, modelStatus, openSettings } = useAgentChatContext();
  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center">
      <AgentAvatar state={avatarState} sizePx={72} />
      <p className="max-w-[240px] text-sm leading-relaxed text-muted-foreground">
        {t(modelStatus === "missing" ? "agent.noModel" : "agent.empty")}
      </p>
      {modelStatus === "missing" && (
        <button
          type="button"
          onClick={openSettings}
          className="cursor-pointer rounded-full bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground shadow-sm"
        >
          {t("agent.openSettings")}
        </button>
      )}
    </div>
  );
}

/** Below each answer: the bookmarks it is based on, and chips on the latest one. */
function AgentAfterAnswer({ turn, latest, send }: AnswerSlotProps) {
  const { t } = useTranslation("ai");
  const { openSettings, copyLinks } = useAgentChatContext();
  const sources = sourcesOfTurn(turn);
  return (
    <div>
      <AgentAnswerSources sources={sources} />
      {latest && (
        <AgentChips
          chips={buildAgentChips(t, sources.length)}
          onSend={(text) => void send(text)}
          onOpenSettings={openSettings}
          onCopyLinks={() => copyLinks(sources)}
        />
      )}
    </div>
  );
}

export const AGENT_CHAT_SLOTS: ChatSlots = {
  headerActions: AgentHeaderActions,
  emptyState: AgentEmptyState,
  afterAnswer: AgentAfterAnswer,
};

export const AGENT_CHAT_RENDERERS: PartRenderers = {
  approval: AgentApprovalCard,
};

/** Tailwind for the slots above, each drawn in a shadow root of its own. */
export const AGENT_CHAT_STYLES = [slotCss];
