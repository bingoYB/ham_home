import { describe, expect, it } from "vitest";
import { parseBookmarkBatchOutput, type BatchOutputFormat } from "../bookmark-batch-output";
import { buildBookmarkBatchPrompt, buildBookmarkBatchSystemPrompt } from "../prompts/bookmark-batch-prompt";

const format = (changes: Partial<BatchOutputFormat> = {}): BatchOutputFormat => ({
  mode: "all", count: 2, categories: ["前端开发", "设计 > 灵感素材"], language: "zh", ...changes,
});

describe("parseBookmarkBatchOutput", () => {
  it("sorts numbered lines by bookmark and field", () => {
    expect(parseBookmarkBatchOutput(
      "[1]\n摘要：讲解 Hooks。\n分类：前端开发\n标签：React, Hooks\n\n[2]\n摘要: 配色灵感。\n分类: 设计 > 灵感素材\n标签: 设计、配色",
      format(),
    )).toEqual([
      { summary: "讲解 Hooks。", category: "前端开发", tags: ["React", "Hooks"] },
      { summary: "配色灵感。", category: "设计 > 灵感素材", tags: ["设计", "配色"] },
    ]);
  });

  it.each([
    ["Markdown around the lines", "### [1]\n**摘要：** 讲解 Hooks。\n**分类**：前端开发\n- 标签：React\n\n**[2]**\n- **摘要**：配色灵感。\n- 分类：设计 > 灵感素材\n- 标签：配色"],
    ["full-width brackets and values on the next line", "【1】\n摘要：\n讲解 Hooks。\n分类：前端开发\n标签：React\n【2】\n摘要：配色灵感。\n分类：\n设计 > 灵感素材\n标签：配色"],
    ["plain numbers and thinking aloud first", "<think>[1] 摘要：想一想</think>\n1.\n摘要：讲解 Hooks。\n分类：前端开发\n标签：React\n2.\n摘要：配色灵感。\n分类：设计 > 灵感素材\n标签：配色"],
    ["English labels", "[1]\nSummary: 讲解 Hooks。\nCategory: 前端开发\nTags: React\n[2]\nsummary: 配色灵感。\ncategory: 设计 > 灵感素材\ntag: 配色"],
  ])("reads answers with %s", (_name, answer) => {
    expect(parseBookmarkBatchOutput(answer, format())).toEqual([
      { summary: "讲解 Hooks。", category: "前端开发", tags: ["React"] },
      { summary: "配色灵感。", category: "设计 > 灵感素材", tags: ["配色"] },
    ]);
  });

  it("takes values without labels when only one field was asked for", () => {
    expect(parseBookmarkBatchOutput("[1] 前端开发\n[2]\n分类：美食", format({ mode: "category" }))).toEqual([
      { category: "前端开发" }, { category: "美食" },
    ]);
    expect(parseBookmarkBatchOutput("标签：React、Hooks", format({ mode: "tags", count: 1 }))).toEqual([{ tags: ["React", "Hooks"] }]);
  });

  it("leaves out what is missing or invalid and keeps the rest", () => {
    expect(parseBookmarkBatchOutput(
      "[2]\n摘要：配色灵感。\n分类：无\n标签：配色\n[7]\n摘要：没有这一条。",
      format(),
    )).toEqual([{}, { summary: "配色灵感。", tags: ["配色"] }]);
  });

  it("keeps the first of several categories, but not when an existing one has a comma in its name", () => {
    const answer = "[1]\n分类：前端开发, React\n[2]\n分类：衣, 食, 住";
    expect(parseBookmarkBatchOutput(answer, format({ categories: ["衣, 食, 住"] }))).toEqual([
      { category: "前端开发" }, { category: "衣, 食, 住" },
    ]);
  });

  it("fails only when nothing can be used, and says why", () => {
    expect(() => parseBookmarkBatchOutput("好的，我来整理这些书签。", format())).toThrow("没有按编号和字段输出结果");
    expect(() => parseBookmarkBatchOutput("[1]\nTags: none", format({ language: "en" }))).toThrow("unknown or empty-value");
  });
});

describe("batch prompt", () => {
  const items = [
    { title: "Hooks", url: "https://react.dev/learn?token=secret", description: "A guide", text: "Hooks let you use state." },
    { title: "Colors", url: "https://dribbble.com/colors" },
  ];

  it("asks for what the parser reads, one entry per bookmark", () => {
    const input = { language: "zh" as const, mode: "all" as const, items, categories: ["前端开发"], tags: ["React"] };
    const prompt = buildBookmarkBatchPrompt(input);
    expect(prompt).toContain("[1]\n标题: Hooks\n网址: react.dev/learn\n说明: A guide\n正文: Hooks let you use state.");
    expect(prompt).toContain("[2]\n标题: Colors\n网址: dribbble.com/colors\n\n");
    expect(prompt).toContain("全部 2 个书签");
    expect(prompt).toContain("常用标签: React");
    expect(prompt).not.toContain("secret");
    // The part that is the same for every request comes first, where providers can cache it.
    expect(buildBookmarkBatchSystemPrompt(input)).toContain("已有分类:\n前端开发");
    expect(prompt).not.toContain("已有分类");
  });

  it("asks only for the field that is wanted, and without numbers for a single bookmark", () => {
    const input = { language: "en" as const, mode: "tags" as const, items: items.slice(0, 1), categories: [], tags: [] };
    expect(buildBookmarkBatchPrompt(input)).toMatch(/^Title: Hooks[\s\S]*in this format:\nTags: …$/);
    expect(buildBookmarkBatchSystemPrompt(input)).not.toMatch(/Summary|Category/);
  });
});
