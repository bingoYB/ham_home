import { useEffect, useState } from "react";
import type { HarnessClient } from "@pi-web-harness/client";
import {
  latestTurn,
  sourcesOfTurn,
  type AgentSource,
} from "@/lib/agent/agent-sources";

const keyOf = (sources: readonly AgentSource[]) =>
  sources.map((source) => source.bookmarkId).join("\n");

/** Keep the same array while the ids are the same: sessions change on every streamed word. */
export function keepIfSame(previous: AgentSource[], next: AgentSource[]): AgentSource[] {
  return keyOf(previous) === keyOf(next) ? previous : next;
}

export interface UseAgentAnswerSourcesReturn {
  /** The bookmarks the latest answer of the session on screen is based on. */
  sources: AgentSource[];
}

/**
 * Follows one session and gives the sources of its latest turn: the bookmarks
 * the last search of that turn found. Empty for a new conversation, and from
 * the start of a turn until its first search returns.
 *
 * Example:
 * ```ts
 * const { sources } = useAgentAnswerSources(client, chatState.sessionId);
 * ```
 */
export function useAgentAnswerSources(
  client: HarnessClient | null,
  sessionId: string | null,
): UseAgentAnswerSourcesReturn {
  const [sources, setSources] = useState<AgentSource[]>([]);

  useEffect(() => {
    setSources([]);
    if (!client || !sessionId) return;
    return client.sessions.subscribe(
      sessionId,
      ({ session }) => {
        const next = sourcesOfTurn(latestTurn(session.messages));
        setSources((previous) => keepIfSame(previous, next));
      },
      // A session that cannot be followed has no sources to show.
      () => setSources((previous) => keepIfSame(previous, [])),
    );
  }, [client, sessionId]);

  return { sources };
}
