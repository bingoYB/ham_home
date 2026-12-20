import { describe, expect, it, vi } from "vitest";
import type { ToolContext } from "@pi-web-harness/runtime-host";
import type { Language } from "@/types";
import { toHostTool, toJsonSchema, toolResultText } from "../host-tools";

describe("toJsonSchema", () => {
  it("rewrites OpenAPI nullable into a JSON Schema type list, at any depth", () => {
    expect(
      toJsonSchema({
        type: "object",
        properties: {
          defaultCategory: { type: "string", nullable: true },
          list: { type: "array", items: { type: "number", nullable: true } },
        },
      }),
    ).toEqual({
      type: "object",
      properties: {
        defaultCategory: { type: ["string", "null"] },
        list: { type: "array", items: { type: ["number", "null"] } },
      },
    });
  });
});

describe("toHostTool", () => {
  it("asks before high-risk tools and labels them in the current language", async () => {
    let language: Language = "zh";
    const execute = vi.fn(async () => ({ deleted: true }));
    const tool = toHostTool(
      {
        name: "delete_bookmark",
        description: "Delete",
        parameters: { type: "object", properties: {} },
        metadata: { riskLevel: "high" },
        execute,
      },
      () => language,
    );

    expect(tool.policy).toBe("ask");
    expect(tool.label).toBe("删除书签");
    language = "en";
    expect(tool.label).toBe("Delete bookmark");

    const context = { sessionId: "s1" } as ToolContext;
    const result = await tool.execute("call-1", { id: "b1" }, undefined, undefined, context);
    expect(execute).toHaveBeenCalledWith({ id: "b1" }, context);
    expect(result).toEqual({ content: [{ type: "text", text: '{"deleted":true}' }], details: null });
    expect(tool.shareDetails).toBe(false);
  });

  it("runs low-risk tools at once", () => {
    const tool = toHostTool(
      { name: "get_categories", description: "", parameters: {}, metadata: { riskLevel: "low" }, execute: () => [] },
      () => "en",
    );
    expect(tool.policy).toBe("auto");
  });

  it("gives the model text", () => {
    expect(toolResultText("plain")).toBe("plain");
    expect(toolResultText(undefined)).toBe("OK");
    expect(toolResultText({ a: 1 })).toBe('{"a":1}');
  });
});
