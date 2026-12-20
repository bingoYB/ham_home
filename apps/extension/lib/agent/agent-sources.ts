import type { Message } from "@pi-web-harness/protocol";

/** Marks tool details that list bookmarks the answer is based on. */
export const AGENT_SOURCES_KIND = "hamhome.sources";

export interface AgentSource {
  bookmarkId: string;
  title: string;
  url: string;
  score?: number;
}

/** What search tools hand to the chat as a result's `details`. */
export interface AgentSourcesDetails {
  kind: typeof AGENT_SOURCES_KIND;
  sources: AgentSource[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Read the sources out of a tool result's details. Details reach clients as
 * untrusted JSON, so anything not in the expected shape is dropped.
 *
 * Example:
 * ```ts
 * parseSourcesDetails({ kind: "hamhome.sources", sources: [{ bookmarkId: "a", title: "A", url: "https://a.dev" }] });
 * // [{ bookmarkId: "a", title: "A", url: "https://a.dev" }]
 * ```
 */
export function parseSourcesDetails(details: unknown): AgentSource[] | null {
  if (!isRecord(details) || details.kind !== AGENT_SOURCES_KIND || !Array.isArray(details.sources)) {
    return null;
  }
  return details.sources.flatMap((item): AgentSource[] => {
    if (!isRecord(item)) return [];
    const { bookmarkId, title, url, score } = item;
    if (typeof bookmarkId !== "string" || typeof url !== "string") return [];
    return [{
      bookmarkId,
      title: typeof title === "string" ? title : url,
      url,
      ...(typeof score === "number" ? { score } : {}),
    }];
  });
}

/**
 * The sources of one answer: those of the last search in its turn, as the
 * assistant built its answer on the latest results.
 *
 * Example:
 * ```ts
 * sourcesOfTurn(turn).map((source) => source.title);
 * ```
 */
export function sourcesOfTurn(turn: readonly Message[]): AgentSource[] {
  for (let index = turn.length - 1; index >= 0; index -= 1) {
    const parts = turn[index].parts;
    for (let partIndex = parts.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = parts[partIndex];
      if (part.type !== "tool-result") continue;
      const sources = parseSourcesDetails((part as { details?: unknown }).details);
      if (sources) return sources;
    }
  }
  return [];
}

/**
 * The messages of the latest turn of a conversation: from the last user input
 * to the end.
 */
export function latestTurn(messages: readonly Message[]): Message[] {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "user") return messages.slice(index);
  }
  return [...messages];
}

/** Only web addresses open from the chat; anything else is shown as text. */
export function isOpenableUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}
