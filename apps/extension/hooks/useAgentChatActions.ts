import { useCallback } from "react";
import type { AgentSource } from "@/lib/agent/agent-sources";
import { getBackgroundService } from "@/lib/services/background-service-client";
import { isContentScriptContext } from "@/utils/browser-api";
import { sourcesToClipboardText } from "@/components/agent/agent-chat-config";

/** The AI tab of HamHome's settings page. */
export const AGENT_SETTINGS_VIEW = "settings?tab=ai";

export interface UseAgentChatActionsReturn {
  /** Open the AI settings: in the app page by hash, from a web page in a new tab. */
  openSettings: () => void;
  /** Copy the links of the sources, one per line. Resolves to whether it worked. */
  copyLinks: (sources: readonly AgentSource[]) => Promise<boolean>;
}

/**
 * What the assistant's chips and empty state do besides sending a message.
 *
 * Example:
 * ```ts
 * const { openSettings } = useAgentChatActions({ onNavigate: close });
 * ```
 */
export function useAgentChatActions(options: {
  /** Called after navigating away, to collapse the window. */
  onNavigate?: () => void;
}): UseAgentChatActionsReturn {
  const { onNavigate } = options;

  const openSettings = useCallback(() => {
    if (isContentScriptContext()) {
      void getBackgroundService()
        .openOptionsPage(AGENT_SETTINGS_VIEW)
        .catch((error: unknown) => console.error("[Agent] Failed to open settings:", error));
    } else {
      window.location.hash = AGENT_SETTINGS_VIEW;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
    onNavigate?.();
  }, [onNavigate]);

  const copyLinks = useCallback(async (sources: readonly AgentSource[]) => {
    const text = sourcesToClipboardText(sources);
    if (!text) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      console.error("[Agent] Failed to copy links:", error);
      return false;
    }
  }, []);

  return { openSettings, copyLinks };
}
