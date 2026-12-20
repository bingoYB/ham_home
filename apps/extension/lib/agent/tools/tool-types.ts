import type { ToolContext } from "@pi-web-harness/runtime-host";

/** A JSON Schema object, as tools and tasks declare their parameters and results. */
export type JsonSchema = Record<string, unknown>;

export type ToolRiskLevel = "low" | "medium" | "high";

/**
 * A HamHome agent tool as the tool modules write it. `toHostTool` turns it into
 * a pi-web-harness `HostTool`: the output becomes the JSON text the model reads,
 * and `details` becomes data the chat UI may show (as untrusted JSON).
 *
 * Example:
 * ```ts
 * const tool: AgentToolDefinition<{ id: string }> = {
 *   name: "delete_bookmark",
 *   description: "Delete a bookmark by ID.",
 *   parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
 *   metadata: { readOnly: false, riskLevel: "high" },
 *   execute: async ({ id }) => ({ deletedId: id }),
 * };
 * ```
 */
export interface AgentToolDefinition<TInput = any, TOutput = unknown> {
  name: string;
  description: string;
  parameters: JsonSchema;
  metadata?: { readOnly?: boolean; riskLevel?: ToolRiskLevel };
  /** `context` is the chat the call belongs to; absent when a task calls the tool. */
  execute(input: TInput, context?: ToolContext): TOutput | Promise<TOutput>;
  /** What the chat UI may draw from a result, such as the bookmark ids found. */
  details?(output: TOutput): unknown;
}
