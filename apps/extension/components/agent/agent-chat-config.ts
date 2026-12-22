/**
 * Fixed options of HamHome's assistant chat: design tokens mapped onto the
 * app's theme variables, the chat features it uses, and its suggestion chips.
 * Pure values and functions, shared by the chat window and its slots.
 */
import type { ChatFeatures, ChatTokens } from "@pi-web-harness/ui-react";
import type { AgentSource } from "@/lib/agent/agent-sources";

/**
 * Settings are HamHome's own page; images are not offered to the assistant.
 * `useAgentChatFeatures` adds the model picker when there are models to choose from.
 */
export const AGENT_CHAT_FEATURES: ChatFeatures = {
  sessions: true,
  settings: false,
  attachments: false,
  launcher: false,
};

/** Assistant bubbles take a light tint of the brand colour, as before. */
const ASSISTANT_TINT = "color-mix(in oklab, var(--primary) 8%, var(--background))";
const HOVER = "color-mix(in oklab, var(--foreground) 6%, var(--background))";

/**
 * The chat's tokens as HamHome's CSS variables. The variables switch with the
 * `.dark` class, so light and dark twins name the same variable.
 */
export const AGENT_CHAT_TOKENS: ChatTokens = {
  colorBg: "var(--background)",
  colorBgDark: "var(--background)",
  colorSurface: "var(--muted)",
  colorSurfaceDark: "var(--muted)",
  colorHover: HOVER,
  colorHoverDark: HOVER,
  colorText: "var(--foreground)",
  colorTextDark: "var(--foreground)",
  colorMuted: "var(--muted-foreground)",
  colorMutedDark: "var(--muted-foreground)",
  colorBorder: "var(--border)",
  colorBorderDark: "var(--border)",
  colorAccent: "var(--primary)",
  colorAccentDark: "var(--primary)",
  colorOnAccent: "var(--primary-foreground)",
  colorOnAccentDark: "var(--primary-foreground)",
  colorUser: "var(--primary)",
  colorUserDark: "var(--primary)",
  colorOnUser: "var(--primary-foreground)",
  colorOnUserDark: "var(--primary-foreground)",
  colorAssistant: ASSISTANT_TINT,
  colorAssistantDark: ASSISTANT_TINT,
  colorCode: "var(--card)",
  colorCodeDark: "var(--card)",
  colorDanger: "var(--destructive)",
  colorDangerDark: "var(--destructive)",
};

/** What a chip below an answer does. */
export type AgentChipAction = "send" | "openSettings" | "copyLinks";

export interface AgentChip {
  label: string;
  action: AgentChipAction;
  /** The message a `send` chip sends. */
  text?: string;
}

type Translate = (key: string) => string;

/**
 * The chips HamHome offers: the defaults of the old assistant, plus copying the
 * links of the answer's sources when it has any.
 *
 * Example:
 * ```ts
 * buildAgentChips(t, 2).map((chip) => chip.action);
 * // ["send", "openSettings", "send", "copyLinks"]
 * ```
 */
export function buildAgentChips(t: Translate, sourceCount = 0): AgentChip[] {
  const chips: AgentChip[] = [
    { label: t("agent.suggestions.features"), action: "send" },
    { label: t("agent.suggestions.settings"), action: "openSettings" },
    { label: t("agent.suggestions.recent"), action: "send" },
  ];
  if (sourceCount > 0) {
    chips.push({ label: t("agent.suggestions.copyLinks"), action: "copyLinks" });
  }
  return chips;
}

/** The links of the sources, one per line, for the clipboard. */
export function sourcesToClipboardText(sources: readonly AgentSource[]): string {
  return sources.map((source) => source.url).filter(Boolean).join("\n");
}

/**
 * The bookmarks an answer used, in the answer's order. Sources whose bookmark
 * is not in the list (deleted since) are left out.
 *
 * Example:
 * ```ts
 * filterBookmarksBySources(bookmarks, [{ bookmarkId: "b", title: "B", url: "https://b.dev" }]);
 * // [bookmark "b"]
 * ```
 */
export function filterBookmarksBySources<T extends { id: string }>(
  bookmarks: readonly T[],
  sources: readonly AgentSource[],
): T[] {
  const byId = new Map(bookmarks.map((bookmark) => [bookmark.id, bookmark]));
  return sources.flatMap((source) => {
    const bookmark = byId.get(source.bookmarkId);
    return bookmark ? [bookmark] : [];
  });
}

/** The chat's label language for HamHome's language setting. */
export function toChatLocale(language: string | undefined): "zh-CN" | "en" {
  return language?.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
}
