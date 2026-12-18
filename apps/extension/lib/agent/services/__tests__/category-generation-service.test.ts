import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
}));

vi.mock("../../harness/run-task", () => ({ runAgentTask: mocks.run }));
vi.mock("../../ai-preferences", () => ({
  readAIPreferences: vi.fn(async () => ({ language: "zh", temperature: undefined })),
}));

describe("CategoryGenerationService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("asks the harness task for a strict recursive category tree", async () => {
    mocks.run.mockResolvedValue({
      categories: [
        {
          name: "开发",
          icon: null,
          children: [{ name: "前端", icon: "code", children: null }],
        },
      ],
    });

    const { categoryGenerationService, generateCategoriesTask } = await import(
      "../category-generation-service"
    );
    const result = await categoryGenerationService.generateCategories("开发分类");
    const [task, input] = mocks.run.mock.calls[0];
    const request = await generateCategoriesTask.prepare(input, {
      signal: new AbortController().signal,
    });

    expect(task).toBe(generateCategoriesTask);
    expect(generateCategoriesTask.outputSchema).toMatchObject({
      required: ["categories"],
      additionalProperties: false,
      $defs: {
        category: {
          required: ["name", "icon", "children"],
          additionalProperties: false,
        },
      },
    });
    expect(request.prompt).toBe("language: zh\n\ndescription:\n开发分类");
    expect(request.temperature).toBe(0.4);
    expect(request.systemPrompt).toContain("分类体系设计助手");
    expect(result).toEqual([
      {
        name: "开发",
        children: [{ name: "前端", icon: "code" }],
      },
    ]);
  });
});
