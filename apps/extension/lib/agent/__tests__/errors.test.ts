import { describe, expect, it } from "vitest";
import { classifyRequestFailure, getAgentErrorMessage, isInvalidAnswer } from "../errors";

describe("agent error messages", () => {
  it("preserves error details serialized across the extension boundary", () => {
    expect(getAgentErrorMessage({ message: "分类包含不支持的字符：", name: "Error" })).toBe("分类包含不支持的字符：");
  });

  it("includes provider HTTP status without replacing the provider message", () => {
    expect(getAgentErrorMessage(Object.assign(new Error("Invalid API key"), { statusCode: 401 }))).toBe("HTTP 401: Invalid API key");
  });

  it("uses a generic fallback only when no message is available", () => {
    expect(getAgentErrorMessage("Connection refused")).toBe("Connection refused");
    expect(getAgentErrorMessage({ message: " " }, "No details")).toBe("No details");
    expect(getAgentErrorMessage(null, "No details")).toBe("No details");
  });
});

describe("classifyRequestFailure", () => {
  it.each([
    ["429 Rate limit reached for gpt-4o-mini on requests per min (RPM)", "busy"],
    ["429 You exceeded your current quota. Quota exceeded for metric: free_tier_requests, limit: 10. Please retry in 32.5s.", "busy"],
    ["529 Overloaded", "busy"],
    ["503 server busy, please try again", "busy"],
    ["您的账户已达到速率限制，请您控制请求频率：访问过于频繁", "busy"],
    ["429 You exceeded your current quota, please check your plan and billing details.", "refused"],
    ["401 Incorrect API key provided", "refused"],
    ["402 Insufficient Balance", "refused"],
    ["400 Your credit balance is too low to access the Anthropic API", "refused"],
    ["404 The model `gpt-x` does not exist or you do not have access to it", "refused"],
    ["Connection error.", "unreachable"],
    ["TypeError: Failed to fetch", "unreachable"],
    ["400 The prompt is too long", "failed"],
    ["模型在 120 秒内没有答完", "failed"],
  ])("%s → %s", (message, failure) => {
    expect(classifyRequestFailure(new Error(message))).toBe(failure);
  });

  it("looks at what caused an error, and knows a model that is not set up", () => {
    expect(classifyRequestFailure(new Error("摘要请求失败", { cause: new Error("429 busy") }))).toBe("busy");
    expect(classifyRequestFailure(Object.assign(new Error("请先配置"), { name: "AINotConfiguredError" }))).toBe("refused");
  });
});

describe("classifyRequestFailure with an unusable answer", () => {
  it.each(["OpenAI API Key 管理", "HTTP 403 Forbidden", "余额宝介绍", "429 Too Many Requests"])("does not read the quoted answer: %s", (title) => {
    const message = `Task "analyzeBookmarkBatch" returned an invalid result: no fields. Model reply: 抱歉，我无法整理《${title}》。`;
    const invalid = Object.assign(new Error(message), { code: "INVALID_TASK_OUTPUT" });
    expect(classifyRequestFailure(invalid)).toBe("failed");
    expect(classifyRequestFailure(new Error("摘要校验失败", { cause: invalid }))).toBe("failed");
  });
});

describe("isInvalidAnswer", () => {
  it("tells an unusable answer from a request that failed", () => {
    const invalid = Object.assign(new Error("invalid result"), { code: "INVALID_TASK_OUTPUT" });
    expect(isInvalidAnswer(new Error("标签校验失败", { cause: invalid }))).toBe(true);
    expect(isInvalidAnswer(new Error("400 Bad request"))).toBe(false);
  });
});
