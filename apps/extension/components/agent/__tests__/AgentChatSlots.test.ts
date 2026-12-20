import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AnswerSlotProps } from "@pi-web-harness/ui-react";
import type { Message } from "@pi-web-harness/protocol";
import { AGENT_CHAT_RENDERERS, AGENT_CHAT_SLOTS, AGENT_CHAT_STYLES } from "../AgentChatSlots";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const AfterAnswer = AGENT_CHAT_SLOTS.afterAnswer as ComponentType<AnswerSlotProps>;

const answer: Message = {
  id: "m3",
  role: "assistant",
  createdAt: 3,
  parts: [{ type: "text", text: "Here they are." }],
};

const turn: Message[] = [
  { id: "m1", role: "user", createdAt: 1, parts: [{ type: "text", text: "find docs" }] },
  {
    id: "m2",
    role: "tool",
    createdAt: 2,
    parts: [
      {
        type: "tool-result",
        toolCallId: "c1",
        name: "search_bookmarks",
        text: "{}",
        details: {
          kind: "hamhome.sources",
          sources: [{ bookmarkId: "b1", title: "Docs", url: "https://docs.dev" }],
        },
      } as Message["parts"][number],
    ],
  },
  answer,
];

const render = (latest: boolean, messages: Message[] = turn) =>
  renderToStaticMarkup(
    createElement(AfterAnswer, { message: answer, turn: messages, latest, send: async () => true }),
  );

describe("AgentChatSlots", () => {
  it("shows the sources the turn's search found below the answer", () => {
    const html = render(false);
    expect(html).toContain("agent.sources");
    expect(html).toContain('href="https://docs.dev"');
  });

  it("offers chips, copying links included, only on the latest answer", () => {
    expect(render(false)).not.toContain("agent.suggestions.features");
    const html = render(true);
    expect(html).toContain("agent.suggestions.features");
    expect(html).toContain("agent.suggestions.settings");
    expect(html).toContain("agent.suggestions.copyLinks");
  });

  it("leaves out sources and copying for an answer without a search", () => {
    const html = render(true, [turn[0], answer]);
    expect(html).not.toContain("agent.sources");
    expect(html).not.toContain("agent.suggestions.copyLinks");
  });

  it("draws approvals with HamHome's card and passes its stylesheet", () => {
    expect(AGENT_CHAT_RENDERERS.approval).toBeDefined();
    expect(AGENT_CHAT_STYLES).toHaveLength(1);
    expect(typeof AGENT_CHAT_STYLES[0]).toBe("string");
  });
});
