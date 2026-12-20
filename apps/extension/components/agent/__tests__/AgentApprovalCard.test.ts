import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ApprovalProps } from "@pi-web-harness/ui-react";
import { AgentApprovalCard, minutesUntil } from "../AgentApprovalCard";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { minutes?: number }) =>
      options?.minutes ? `${key}:${options.minutes}` : key,
  }),
}));

function render(props: Partial<ApprovalProps> & { approval?: Partial<ApprovalProps["approval"]> }) {
  return renderToStaticMarkup(
    createElement(AgentApprovalCard, {
      armed: props.armed ?? true,
      decide: props.decide ?? (() => {}),
      approval: {
        id: "a1",
        toolCallId: "c1",
        tool: "delete_bookmark",
        args: { id: "b1" },
        ...props.approval,
      },
    }),
  );
}

describe("AgentApprovalCard", () => {
  it("shows the host's title, target and description as text", () => {
    const html = render({
      approval: {
        title: "Delete bookmark",
        target: "<img src=x onerror=alert(1)>",
        description: "It moves to the trash.",
      },
    });
    expect(html).toContain("Delete bookmark");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<img");
    expect(html).toContain("It moves to the trash.");
  });

  it("falls back to the tool name without a title", () => {
    expect(render({})).toContain("delete_bookmark");
  });

  it("disables both answers until the chat arms them", () => {
    const html = render({ armed: false });
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(render({ armed: true })).not.toContain('disabled=""');
  });

  it("styles the yes of a destructive call as destructive", () => {
    expect(render({ approval: { destructive: true } })).toContain("bg-destructive");
    expect(render({ approval: { destructive: false } })).not.toContain("bg-destructive");
  });

  it("says when the host will answer no by itself", () => {
    const html = render({ approval: { expiresAt: Date.now() + 120_000 } });
    expect(html).toContain("agent.approval.timeoutHint:2");
    expect(render({})).not.toContain("agent.approval.timeoutHint");
  });

  it("rounds the time left to whole minutes, at least one", () => {
    expect(minutesUntil(1_000 + 120_000, 1_000)).toBe(2);
    expect(minutesUntil(1_000 + 5_000, 1_000)).toBe(1);
    expect(minutesUntil(0, 1_000)).toBe(1);
  });
});
