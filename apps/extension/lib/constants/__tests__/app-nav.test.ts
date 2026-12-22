import { describe, expect, it } from "vitest";
import { i18nResources } from "@/lib/i18n/resources";
import { APP_NAV_GROUPS } from "../app-nav";

/** Resolve an i18next "namespace:path.to.key" against one language's resources */
function lookup(language: keyof typeof i18nResources, key: string): unknown {
  const [namespace, path] = key.split(":");
  return path
    .split(".")
    .reduce<any>((node, part) => node?.[part], (i18nResources[language] as any)[namespace]);
}

describe("APP_NAV_GROUPS", () => {
  it("lists every view exactly once", () => {
    const views = APP_NAV_GROUPS.flatMap((group) => group.items.map((item) => item.view));
    expect(views).toHaveLength(13);
    expect(new Set(views).size).toBe(views.length);
  });

  it.each(["zh", "en"] as const)("has %s text for every group and item", (language) => {
    const keys = APP_NAV_GROUPS.flatMap((group) => [
      group.labelKey,
      ...group.items.map((item) => item.titleKey),
    ]);
    for (const key of keys) {
      expect(lookup(language, key), key).toEqual(expect.any(String));
    }
  });
});
