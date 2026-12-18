export interface BookmarkPinyinMatches {
  fullSpellingIds: string[];
  initialIds: string[];
}

export function normalizePinyinQuery(query: string): string {
  const normalized = query
    .normalize("NFKD")
    .toLowerCase()
    .replace(/u\u0308/g, "v")
    .replace(/[\p{M}\s'’]/gu, "");

  return /^[a-z]+$/.test(normalized) ? normalized : "";
}
