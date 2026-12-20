import type { HostTool } from "@pi-web-harness/runtime-host";
import type { Language } from "@/types";
import type { AgentToolDefinition, JsonSchema } from "../tools/tool-types";
import { getToolDisplayName } from "../tools/tool-display-names";

/**
 * Rewrite OpenAPI-style `nullable: true` into JSON Schema (`type: [T, "null"]`),
 * which is what the harness validates tool arguments against.
 *
 * Example:
 * ```ts
 * toJsonSchema({ type: "string", nullable: true }); // { type: ["string", "null"] }
 * ```
 */
export function toJsonSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toJsonSchema);
  if (!schema || typeof schema !== "object") return schema;

  const { nullable, ...rest } = schema as JsonSchema;
  const result: JsonSchema = {};
  for (const [key, value] of Object.entries(rest)) {
    result[key] = toJsonSchema(value);
  }
  if (nullable === true && typeof result.type === "string") {
    result.type = [result.type, "null"];
  }
  return result;
}

/** The text the model reads for a tool's output. */
export function toolResultText(output: unknown): string {
  if (typeof output === "string") return output;
  if (output === undefined) return "OK";
  return JSON.stringify(output);
}

/**
 * Wrap a HamHome tool as a harness host tool. The label follows the language
 * the extension uses when a run starts; high-risk tools ask the user first.
 *
 * Example:
 * ```ts
 * const hostTool = toHostTool(deleteBookmarkTool, () => "zh");
 * hostTool.label; // "删除书签"
 * ```
 */
export function toHostTool(
  tool: AgentToolDefinition,
  language: () => Language,
): HostTool {
  const parameters = toJsonSchema(tool.parameters) as HostTool["parameters"];
  return {
    name: tool.name,
    description: tool.description,
    parameters,
    // Read when a run starts, so a run uses the language of that moment.
    get label() {
      return getToolDisplayName(tool.name, language());
    },
    policy: tool.metadata?.riskLevel === "high" ? "ask" : "auto",
    shareDetails: Boolean(tool.details),
    async execute(_callId, params, signal, _onUpdate, context) {
      signal?.throwIfAborted();
      const output = await tool.execute(params, context);
      return {
        content: [{ type: "text", text: toolResultText(output) }],
        details: tool.details ? (tool.details(output) ?? null) : null,
      };
    },
  };
}
