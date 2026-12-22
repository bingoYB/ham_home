import { parseCategoryPath } from "@/components/common/CategoryTree";
import { bookmarkStorage } from "@/lib/storage/bookmark-storage";
import type { LocalCategory } from "@/types";
import { getCategoryPath } from "@/utils/bookmark-utils";

/** Compares paths whatever the spaces around their separators. */
const toPathKey = (path: string) => path.toLowerCase().split(">").map((part) => part.trim()).join(">");

export function matchCategoryByName(
  categoryName: string,
  categories: readonly LocalCategory[],
): { matched: boolean; categoryId: string | null } {
  const searchName = categoryName.toLowerCase();

  // Models are given paths such as "Design > Tools" and copy them. Two categories can share a name, not a path.
  if (categoryName.includes(">")) {
    const byId = new Map(categories.map((category) => [category.id, category]));
    const path = toPathKey(categoryName);
    const samePath = categories.find(({ id, name }) => toPathKey(getCategoryPath(id, byId, name)) === path);
    if (samePath) return { matched: true, categoryId: samePath.id };
  }

  const parentIds = new Set(categories.map((category) => category.parentId).filter(Boolean));
  const isLeaf = (category: LocalCategory) => !parentIds.has(category.id);

  const exactMatches = categories.filter(
    (category) => category.name.toLowerCase() === searchName,
  );
  if (exactMatches.length > 0) {
    const leafMatch = exactMatches.find(isLeaf);
    return { matched: true, categoryId: (leafMatch || exactMatches[0]).id };
  }

  const fuzzyMatches = categories.filter(
    (category) =>
      category.name.toLowerCase().includes(searchName) ||
      searchName.includes(category.name.toLowerCase()),
  );
  if (fuzzyMatches.length > 0) {
    const leafMatch = fuzzyMatches.find(isLeaf);
    return { matched: true, categoryId: (leafMatch || fuzzyMatches[0]).id };
  }

  return { matched: false, categoryId: null };
}

export async function createAIRecommendedCategory(
  categoryPath: string,
  currentCategories: LocalCategory[],
): Promise<{ categoryId: string | null; newCategories: LocalCategory[] }> {
  const parts = parseCategoryPath(categoryPath);
  if (parts.length === 0) {
    return { categoryId: null, newCategories: [] };
  }

  let allCategories = [...currentCategories];
  let parentId: string | null = null;
  let finalCategory: LocalCategory | null = null;
  const newCategories: LocalCategory[] = [];

  for (const partName of parts) {
    const trimmedName = partName.trim();
    if (!trimmedName) {
      continue;
    }

    const existing = allCategories.find(
      (category) =>
        category.name.toLowerCase() === trimmedName.toLowerCase() &&
        category.parentId === parentId,
    );

    if (existing) {
      parentId = existing.id;
      finalCategory = existing;
      continue;
    }

    try {
      const newCategory = await bookmarkStorage.createCategory(
        trimmedName,
        parentId,
      );
      newCategories.push(newCategory);
      allCategories = [...allCategories, newCategory];
      parentId = newCategory.id;
      finalCategory = newCategory;
    } catch (error) {
      const latestCategories = await bookmarkStorage.getCategories();
      const fallback = latestCategories.find(
        (category) =>
          category.name.toLowerCase() === trimmedName.toLowerCase() &&
          category.parentId === parentId,
      );

      if (!fallback) {
        throw error;
      }

      allCategories = latestCategories;
      parentId = fallback.id;
      finalCategory = fallback;
    }
  }

  return {
    categoryId: finalCategory?.id || null,
    newCategories,
  };
}
