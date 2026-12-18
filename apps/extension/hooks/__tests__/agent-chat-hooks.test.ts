import { describe, expect, it } from "vitest";
import { keepIfSame } from "../useAgentAnswerSources";
import { avatarStateOf } from "../useAgentChatWindow";

const state = (status: "idle" | "running" | "completed" | "failed", waiting = false) => ({
  sessionId: "s1",
  status,
  waiting,
});

describe("avatarStateOf", () => {
  it("is alert while a tool call waits for the user, even during a run", () => {
    expect(avatarStateOf(state("running", true), false)).toBe("alerting");
  });

  it("is alert after a failed run", () => {
    expect(avatarStateOf(state("failed"), true)).toBe("alerting");
  });

  it("works while a run goes", () => {
    expect(avatarStateOf(state("running"), true)).toBe("working");
  });

  it("sleeps when idle and left alone, and is plain otherwise", () => {
    expect(avatarStateOf(state("completed"), true)).toBe("sleeping");
    expect(avatarStateOf(state("idle"), false)).toBeUndefined();
  });
});

describe("keepIfSame", () => {
  const a = { bookmarkId: "a", title: "A", url: "https://a.dev" };
  const b = { bookmarkId: "b", title: "B", url: "https://b.dev" };

  it("keeps the previous array for the same bookmarks", () => {
    const previous = [a, b];
    expect(keepIfSame(previous, [{ ...a }, { ...b }])).toBe(previous);
  });

  it("takes the next array when the bookmarks or their order change", () => {
    const next = [b, a];
    expect(keepIfSame([a, b], next)).toBe(next);
    expect(keepIfSame([a], [])).toEqual([]);
  });
});
