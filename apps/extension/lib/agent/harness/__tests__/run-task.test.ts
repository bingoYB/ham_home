import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Language } from "@/types";
import type { AIStatus } from "../../ai-status";

const mocks = vi.hoisted(() => ({
  status: { configured: false } as AIStatus,
  language: "zh" as Language,
  run: vi.fn(),
}));
vi.mock("../../ai-status", () => ({
  getAIStatus: async () => mocks.status,
  getScenarioStatus: (status: AIStatus, scenario?: keyof NonNullable<AIStatus["scenarios"]>) =>
    (scenario && status.scenarios?.[scenario]) || status,
}));
vi.mock("@/lib/storage/config-storage", () => ({
  configStorage: { getSettings: async () => ({ language: mocks.language }) },
}));
vi.mock("../agent-client", () => ({ getAgentClient: () => ({ tasks: { run: mocks.run } }) }));

import { runAgentTask } from "../run-task";

const task = { name: "analyzeBookmarkBatch" };

describe("runAgentTask", () => {
  beforeEach(() => {
    mocks.run.mockReset().mockResolvedValue({ output: "done" });
    mocks.status = { configured: true };
    mocks.language = "zh";
  });

  it("returns the output of the task", async () => {
    await expect(runAgentTask(task, { scenario: "batch" })).resolves.toBe("done");
  });

  it.each<[Language, RegExp]>([["zh", /请先在设置中配置 AI/], ["en", /Set up an AI service/]])(
    "says in the language of the interface that no AI is set up (%s)",
    async (language, message) => {
      mocks.status = { configured: false };
      mocks.language = language;
      await expect(runAgentTask(task, {})).rejects.toMatchObject({ name: "AINotConfiguredError", message: expect.stringMatching(message) });
      expect(mocks.run).not.toHaveBeenCalled();
    },
  );

  it("names the endpoint chosen for the scenario when only that one cannot answer", async () => {
    mocks.status = { configured: true, scenarios: { batch: { configured: false, name: "家里的 Ollama" } } };
    await expect(runAgentTask(task, { scenario: "batch" })).rejects.toThrow("家里的 Ollama");
    await expect(runAgentTask(task, { scenario: "save" })).resolves.toBe("done");
  });
});
