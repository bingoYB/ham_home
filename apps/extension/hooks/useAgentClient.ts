import { useEffect, useMemo, useState } from "react";
import type { HarnessClient } from "@pi-web-harness/client";
import { connectContentClient } from "@pi-web-harness/adapter-webextension/content";
import { getAgentClient } from "@/lib/agent/harness/agent-client";
import { isContentScriptContext } from "@/utils/browser-api";

type ContentClient = ReturnType<typeof connectContentClient>;

export interface UseAgentClientReturn {
  /** The harness client, or null while the chat is not active in a web page. */
  client: HarnessClient | null;
}

/**
 * The harness client the assistant chat talks to.
 *
 * In an extension page it is the page's shared client. In a web page (the
 * in-page bookmark panel) a content-script client is connected only while the
 * chat is active and disconnected when it is not: a connected client wakes
 * the background each time it goes to sleep.
 *
 * Example:
 * ```ts
 * const { client } = useAgentClient(isPanelOpen);
 * ```
 */
export function useAgentClient(active: boolean): UseAgentClientReturn {
  const inWebPage = useMemo(() => isContentScriptContext(), []);
  const [contentClient, setContentClient] = useState<ContentClient | null>(null);

  useEffect(() => {
    if (!inWebPage || !active) return;
    const connected = connectContentClient();
    setContentClient(connected);
    return () => {
      setContentClient(null);
      connected.disconnect();
    };
  }, [inWebPage, active]);

  const pageClient = useMemo(
    () => (inWebPage || !active ? null : getAgentClient()),
    [inWebPage, active],
  );

  return { client: inWebPage ? contentClient : pageClient };
}
