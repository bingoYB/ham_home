import { describe, expect, it, vi } from "vitest";
import type { ToolCallInfo } from "@pi-web-harness/runtime-host";

vi.mock("@/lib/storage", () => ({
  bookmarkStorage: {
    getBookmarkById: vi.fn(async (id: string) =>
      id === "b1" ? { id: "b1", title: "React 性能优化", url: "https://react.dev" } : null,
    ),
    getCategories: vi.fn(async () => [
      { id: "c1", name: "开发", parentId: null },
      { id: "c2", name: "前端", parentId: "c1" },
      { id: "c3", name: "React", parentId: "c2" },
    ]),
  },
  configStorage: { getCustomFilters: vi.fn(async () => []) },
  tabGroupRulesStorage: { getRules: vi.fn(async () => []) },
}));
vi.mock("wxt/browser", () => ({
  browser: {
    tabs: {
      get: vi.fn(async (id: number) => ({ id, title: `Tab ${id}` })),
    },
  },
}));

const { decideToolCall, describeApproval, TOOL_APPROVAL_TIMEOUT_MS } = await import("../approvals");

function call(tool: string, args: unknown, provided = false): ToolCallInfo {
  return { sessionId: "s1", runId: "r1", tool, args, provided };
}

describe("decideToolCall", () => {
  it("lets a single read-later update run and leaves the rest to the tool", () => {
    expect(decideToolCall(call("update_read_later_status", { bookmarkIds: ["a"] }))).toBe("auto");
    expect(decideToolCall(call("update_read_later_status", { bookmarkIds: ["a", "b"] }))).toBeUndefined();
    expect(decideToolCall(call("delete_bookmark", { id: "b1" }))).toBeUndefined();
  });

  it("never decides for a tool a client provides", () => {
    expect(decideToolCall(call("update_read_later_status", { bookmarkIds: [] }, true))).toBeUndefined();
  });

  it("refuses unanswered approvals after two minutes", () => {
    expect(TOOL_APPROVAL_TIMEOUT_MS).toBe(120_000);
  });
});

describe("describeApproval", () => {
  it("names the bookmark of a permanent delete and asks every time", async () => {
    await expect(describeApproval(call("delete_bookmark", { id: "b1", permanent: true }), "zh")).resolves.toEqual({
      title: "删除书签",
      target: "React 性能优化",
      description: "永久删除，无法恢复。",
      destructive: true,
      remember: false,
    });
  });

  it("warns that deleting a category also deletes its subcategories", async () => {
    await expect(describeApproval(call("delete_category", { id: "c1" }), "zh")).resolves.toMatchObject({
      title: "删除分类",
      target: "开发",
      description: "会同时删除 2 个子分类，其中的书签会移到「未分类」。",
      destructive: true,
    });
  });

  it("lists the tabs it would close, in English", async () => {
    await expect(describeApproval(call("archive_tabs", { tabIds: [1, 2] }), "en")).resolves.toMatchObject({
      target: "Tab 1、Tab 2",
      description: "Closes 2 tabs; they can be found under Tabs → Archive.",
      destructive: true,
    });
  });

  it("does not take the target from the model when the id is unknown", async () => {
    const prompt = await describeApproval(call("update_read_later_status", { bookmarkIds: ["a", "b"] }), "en");
    expect(prompt).toMatchObject({ description: "Updates 2 Read later items.", destructive: false });
    expect(prompt.target).toBeUndefined();
  });
});
