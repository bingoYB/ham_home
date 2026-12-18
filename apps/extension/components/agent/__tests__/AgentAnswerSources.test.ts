import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AgentAnswerSources } from "../AgentAnswerSources";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const render = (sources: Parameters<typeof AgentAnswerSources>[0]["sources"], limit?: number) =>
  renderToStaticMarkup(createElement(AgentAnswerSources, { sources, limit }));

describe("AgentAnswerSources", () => {
  it("draws nothing without sources", () => {
    expect(render([])).toBe("");
  });

  it("links web addresses in a new tab without an opener", () => {
    const html = render([{ bookmarkId: "a", title: "A", url: "https://a.dev/x" }]);
    expect(html).toContain('href="https://a.dev/x"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("shows other addresses as text", () => {
    const html = render([{ bookmarkId: "a", title: "A", url: "javascript:alert(1)" }]);
    expect(html).not.toContain("href=");
    expect(html).toContain("javascript:alert(1)");
  });

  it("escapes titles from tool results", () => {
    const html = render([{ bookmarkId: "a", title: "<b>x</b>", url: "https://a.dev" }]);
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  it("shows at most the limit, numbered", () => {
    const sources = ["a", "b", "c"].map((id) => ({ bookmarkId: id, title: id, url: `https://${id}.dev` }));
    const html = render(sources, 2);
    expect(html).toContain(">1. a<");
    expect(html).toContain(">2. b<");
    expect(html).not.toContain("https://c.dev");
  });
});
