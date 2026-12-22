import { describe, expect, it } from "vitest";
import { thinkingOffFields } from "../thinking-off";

const chat = (id: string, baseUrl: string) => thinkingOffFields({ id, baseUrl, api: "openai-completions" });

describe("thinkingOffFields", () => {
  it("uses the switch of the model's own API", () => {
    expect(chat("deepseek-v4-pro", "https://api.deepseek.com/v1")).toEqual([{ thinking: { type: "disabled" } }]);
    expect(chat("glm-4.7", "https://open.bigmodel.cn/api/paas/v4")).toEqual([{ thinking: { type: "disabled" } }]);
    expect(chat("kimi-k2.6", "https://api.moonshot.cn/v1")).toEqual([{ thinking: { type: "disabled" } }]);
    expect(chat("qwen3.7-plus", "https://example.com/v1")).toEqual([{ enable_thinking: false }]);
  });

  it("asks for the lowest effort first where a model only knows efforts", () => {
    expect(chat("gpt-5-mini", "https://api.openai.com/v1")).toEqual([
      { reasoning_effort: "none" },
      { reasoning_effort: "minimal" },
      { reasoning_effort: "low" },
    ]);
    expect(chat("glm-5.4", "https://open.bigmodel.cn/api/paas/v4")).toEqual([{ reasoning_effort: "low" }]);
    expect(thinkingOffFields({ id: "o3", api: "openai-responses", baseUrl: "https://api.openai.com/v1" })).toEqual([
      { reasoning: { effort: "low" } },
    ]);
  });

  it("follows the host where it has a switch of its own", () => {
    expect(chat("Qwen/Qwen3-8B", "https://api.siliconflow.cn/v1")).toEqual([{ enable_thinking: false }]);
    expect(chat("zai-org/GLM-4.6", "https://api.siliconflow.cn/v1")).toEqual([{ enable_thinking: false }]);
    expect(chat("qwen/qwen3.8-27b", "https://api.groq.com/openai/v1")).toEqual([{ reasoning_effort: "none" }]);
    expect(chat("deepseek/deepseek-v4-pro", "https://openrouter.ai/api/v1")).toEqual([{ reasoning: { effort: "none" } }]);
    expect(chat("Qwen/Qwen3-8B", "http://192.168.1.8:8000/v1")).toEqual([
      { chat_template_kwargs: { enable_thinking: false, thinking: false } },
    ]);
    expect(chat("qwen3:4b", "http://localhost:11434/v1")).toEqual([{ reasoning_effort: "none" }]);
    expect(chat("gpt-oss:20b", "http://localhost:11434/v1")).toEqual([{ reasoning_effort: "low" }]);
  });

  it("lowers the effort of Claude models that think by default", () => {
    const claude = (id: string) =>
      thinkingOffFields({ id, api: "anthropic-messages", baseUrl: "https://api.anthropic.com" });
    expect(claude("claude-haiku-5-5")).toEqual([{ output_config: { effort: "low" } }]);
    expect(claude("claude-opus-5-6")).toEqual([{ output_config: { effort: "low" } }]);
    expect(claude("claude-haiku-4-5")).toEqual([]);
    expect(claude("claude-3-5-haiku-latest")).toEqual([]);
  });

  it("adds nothing for models that do not think", () => {
    for (const id of ["gpt-4o-mini", "gpt-35-turbo", "moonshot-v1-8k", "glm-4-flash", "deepseek-chat", "gemini-2.0-flash", "Qwen/Qwen2.5-7B-Instruct"]) {
      expect(chat(id, "https://example.com/v1"), id).toEqual([]);
    }
    expect(chat("llama-3.1-8b", "not a url")).toEqual([]);
  });
});
