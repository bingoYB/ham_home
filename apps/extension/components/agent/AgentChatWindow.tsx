import type { HarnessClient } from "@pi-web-harness/client";
import { cn } from "@hamhome/ui";
import type { UseGlobalAgentReturn } from "@/hooks/useGlobalAgent";
import type { PanelPosition } from "@/types";
import { AgentChat } from "./AgentChat";

export interface AgentChatWindowProps {
  agent: UseGlobalAgentReturn;
  client: HarnessClient;
  /** Kept mounted while collapsed, so the chat keeps its conversation. */
  hidden: boolean;
  /**
   * In a web page: the side the bookmark panel is on. The window opens beside
   * the panel, so the panel's list, filtered to the answer's sources, stays
   * in view. Absent in the app page: the window sits in the bottom right.
   */
  beside?: PanelPosition;
}

const PAGE_PLACEMENT =
  "bottom-4 left-4 right-4 md:left-auto md:right-4 md:w-[420px] max-w-[calc(100%-2rem)]";
// 360px panel + its 4px inset + a 12px gap; on a narrow page the window overlaps the panel.
const BESIDE_PLACEMENT: Record<PanelPosition, string> = {
  left: "bottom-4 left-[max(1rem,min(376px,calc(100vw_-_436px)))] w-[420px] max-w-[calc(100vw_-_2rem)]",
  right: "bottom-4 right-[max(1rem,min(376px,calc(100vw_-_436px)))] w-[420px] max-w-[calc(100vw_-_2rem)]",
};

/**
 * HamHome's assistant window: a fixed, rounded box with the chat inside.
 *
 * Collapsed, the window is invisible and inert but keeps its layout
 * (`visibility: hidden`, not `display: none`): the chat measures itself
 * while collapsed, such as the composer growing to fit its text when the
 * launcher bar hands a message over, and those sizes must be right when the
 * window opens. It is transparent as well: the root of the chat resets the
 * properties it inherits, so `visibility` alone would leave the chat drawn.
 */
export function AgentChatWindow({ agent, client, hidden, beside }: AgentChatWindowProps) {
  return (
    <div
      className={cn(
        "fixed z-50",
        beside ? BESIDE_PLACEMENT[beside] : PAGE_PLACEMENT,
        hidden && "invisible opacity-0 pointer-events-none",
      )}
      data-slot="agent-chat-window"
      aria-hidden={hidden || undefined}
      inert={hidden}
    >
      <div
        className={cn(
          "flex h-[min(660px,calc(100vh-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-background",
          "shadow-[0_0_40px_rgba(0,0,0,0.1)] ring-1 ring-black/5 dark:shadow-[0_0_40px_rgba(255,255,255,0.05)] dark:ring-white/10",
          // Applied on each opening, so the opening animation plays every time.
          !hidden && "animate-in fade-in-0 slide-in-from-bottom-4 zoom-in-[0.96] duration-250",
          beside === "left" ? "origin-bottom-left" : "origin-bottom-right",
        )}
      >
        <AgentChat agent={agent} client={client} className="min-h-0 flex-1" />
      </div>
    </div>
  );
}
