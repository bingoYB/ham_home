import { describe, expect, it } from "vitest";
import {
  AGENT_CHAT_FEATURES,
  AGENT_CHAT_TOKENS,
  buildAgentChips,
  filterBookmarksBySources,
  sourcesToClipboardText,
  toChatLocale,
} from "../agent-chat-config";

const t = (key: string) => key;

const source = (bookmarkId: string, url = `https://${bookmarkId}.dev`) => ({
  bookmarkId,
  title: bookmarkId.toUpperCase(),
  url,
});

describe("agent chat config", () => {
  it("keeps settings, model picking and images out of the chat", () => {
    expect(AGENT_CHAT_FEATURES).toMatchObject({
      sessions: true,
      settings: false,
      modelPicker: false,
      attachments: false,
      launcher: false,
    });
  });

  it("maps the chat's colours onto HamHome's theme variables", () => {
    expect(AGENT_CHAT_TOKENS.colorBg).toBe("var(--background)");
    expect(AGENT_CHAT_TOKENS.colorAccent).toBe("var(--primary)");
    // Light and dark name the same variable, which switches with the .dark class.
    expect(AGENT_CHAT_TOKENS.colorAccentDark).toBe(AGENT_CHAT_TOKENS.colorAccent);
    expect(AGENT_CHAT_TOKENS.colorUserDark).toBe(AGENT_CHAT_TOKENS.colorUser);
  });

  it("offers the default chips, and copying links only when there are sources", () => {
    expect(buildAgentChips(t).map((chip) => chip.action)).toEqual([
      "send",
      "openSettings",
      "send",
    ]);
    expect(buildAgentChips(t, 2).map((chip) => chip.action)).toEqual([
      "send",
      "openSettings",
      "send",
      "copyLinks",
    ]);
  });

  it("copies one link per line and skips empty ones", () => {
    expect(sourcesToClipboardText([source("a"), source("b", ""), source("c")])).toBe(
      "https://a.dev\nhttps://c.dev",
    );
  });

  it("lists the answer's bookmarks in the answer's order and drops missing ones", () => {
    const bookmarks = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(
      filterBookmarksBySources(bookmarks, [source("c"), source("gone"), source("a")]).map(
        (bookmark) => bookmark.id,
      ),
    ).toEqual(["c", "a"]);
  });

  it("picks the chat's label language from HamHome's language", () => {
    expect(toChatLocale("zh")).toBe("zh-CN");
    expect(toChatLocale("zh-CN")).toBe("zh-CN");
    expect(toChatLocale("en")).toBe("en");
    expect(toChatLocale(undefined)).toBe("en");
  });
});
