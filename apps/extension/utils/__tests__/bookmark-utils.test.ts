import { describe, expect, it } from "vitest";
import { createBookmarkDateFormatter, formatDate, getCategoryPath } from "../bookmark-utils";

describe("书签展示索引", () => {
  it("索引与数组使用相同的多级路径，缺失或环形父节点能结束遍历", () => {
    const categories = [
      { id: "child", parentId: "root", name: "组件", createdAt: 1, order: 0 },
      { id: "root", parentId: null, name: "前端", createdAt: 1, order: 1 },
    ];
    const index = new Map(categories.map((item) => [item.id, item]));
    for (const source of [index, categories]) {
      expect(getCategoryPath("child", source, "其他")).toBe("前端 > 组件");
      expect(getCategoryPath("missing", source, "其他")).toBe("其他");
    }
    index.set("root", { ...categories[1], parentId: "child" });
    expect(getCategoryPath("child", index, "其他")).toBe("前端 > 组件");
  });

  it("复用日期格式器时保留相对日期与各语言的格式", () => {
    for (const locale of ["zh", "en"]) {
      const formatter = createBookmarkDateFormatter(locale);
      expect(formatDate(Date.now(), formatter, "today", "yesterday")).toBe("today");
      expect(formatDate(1, formatter, "", "")).toBe(formatDate(1, locale, "", ""));
    }
  });
});
