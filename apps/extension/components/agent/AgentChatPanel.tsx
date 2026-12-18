import { createPortal } from "react-dom";
import type { UseGlobalAgentReturn } from "@/hooks/useGlobalAgent";
import type { PanelPosition } from "@/types";
import { AgentChatWindow } from "./AgentChatWindow";
import { AgentLauncherBar } from "./AgentLauncherBar";

export interface AgentChatPanelProps {
  /** From `useGlobalAgent`, called where the latest answer's sources are needed too. */
  agent: UseGlobalAgentReturn;
  /** The launcher bar fills its container, as at the bottom of the bookmark panel. */
  inline?: boolean;
  /**
   * In a web page: where the open window is portaled, outside the bookmark
   * panel and its transform, which would otherwise hold the fixed window.
   */
  portalContainer?: HTMLElement;
  /** In a web page: the side the bookmark panel is on, so the window opens beside it. */
  panelPosition?: PanelPosition;
}

/**
 * The assistant's entry: the collapsed launcher bar, or the open window with
 * the chat. The chat stays mounted while collapsed, so its conversation and
 * run state survive closing the window.
 */
export function AgentChatPanel({
  agent,
  inline = false,
  portalContainer,
  panelPosition,
}: AgentChatPanelProps) {
  const chatWindow = agent.client ? (
    <AgentChatWindow
      agent={agent}
      client={agent.client}
      hidden={!agent.isOpen}
      beside={portalContainer ? panelPosition : undefined}
    />
  ) : null;

  return (
    <>
      {!agent.isOpen && (
        <AgentLauncherBar
          inline={inline}
          query={agent.launcherQuery}
          busy={agent.busy}
          onQueryChange={agent.setLauncherQuery}
          onOpen={agent.open}
          onSubmit={agent.submitLauncher}
        />
      )}
      {chatWindow && portalContainer ? createPortal(chatWindow, portalContainer) : chatWindow}
    </>
  );
}
