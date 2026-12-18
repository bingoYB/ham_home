import { pinyin } from "pinyin-pro";
import { bookmarkStorage } from "@/lib/storage/bookmark-storage";
import type { LocalBookmark } from "@/types";
import {
  normalizePinyinQuery,
  type BookmarkPinyinMatches,
} from "./bookmark-pinyin-query.utils";

interface PinyinSegment {
  fullSpelling: string;
  initials: string;
  syllableBoundaries: Uint8Array;
}

interface IndexEntry {
  title: string;
  description: string;
  tags: string[];
  segments: PinyinSegment[];
}

function indexSegment(text: string): PinyinSegment {
  const syllables = pinyin(text, { type: "array", toneType: "none", v: true });
  const fullSpelling = syllables.join("");
  // One bit per offset, including the end of the final syllable.
  const syllableBoundaries = new Uint8Array(
    Math.ceil((fullSpelling.length + 1) / 8),
  );
  syllableBoundaries[0] = 1;

  let offset = 0;
  let initials = "";
  for (const syllable of syllables) {
    initials += syllable[0];
    offset += syllable.length;
    syllableBoundaries[offset >> 3] |= 1 << (offset % 8);
  }

  return { fullSpelling, initials, syllableBoundaries };
}

function isSyllableBoundary(boundaries: Uint8Array, offset: number): boolean {
  return (boundaries[offset >> 3] & (1 << (offset % 8))) !== 0;
}

function matchesFullSpelling(segment: PinyinSegment, query: string): boolean {
  const { fullSpelling, syllableBoundaries } = segment;
  let start = fullSpelling.indexOf(query);
  while (start !== -1) {
    if (
      isSyllableBoundary(syllableBoundaries, start) &&
      isSyllableBoundary(syllableBoundaries, start + query.length)
    ) {
      return true;
    }
    start = fullSpelling.indexOf(query, start + 1);
  }
  return false;
}

export class BookmarkPinyinSearch {
  private bookmarks?: LocalBookmark[];
  private pendingBookmarks?: Promise<LocalBookmark[]>;
  private indexedBookmarks?: LocalBookmark[];
  private index = new Map<string, IndexEntry>();

  constructor() {
    bookmarkStorage.watchBookmarks((bookmarks) => {
      this.bookmarks = bookmarks;
    });
  }

  private updateIndex(bookmarks: LocalBookmark[]): void {
    const updatedIndex = new Map<string, IndexEntry>();
    for (const { id, title, description, tags, isDeleted } of bookmarks) {
      if (isDeleted) continue;

      const existing = this.index.get(id);
      if (
        existing &&
        existing.title === title &&
        existing.description === description &&
        existing.tags.length === tags.length &&
        existing.tags.every((tag, index) => tag === tags[index])
      ) {
        updatedIndex.set(id, existing);
        continue;
      }

      const segments = [title, description, ...tags].flatMap((field) =>
        (field.match(/\p{Script=Han}+/gu) ?? []).map(indexSegment),
      );
      updatedIndex.set(id, { title, description, tags, segments });
    }

    this.index = updatedIndex;
    this.indexedBookmarks = bookmarks;
  }

  async search(query: string): Promise<BookmarkPinyinMatches> {
    const normalizedQuery = normalizePinyinQuery(query);
    const matches: BookmarkPinyinMatches = { fullSpellingIds: [], initialIds: [] };
    if (!normalizedQuery) return matches;

    if (!this.bookmarks) {
      this.pendingBookmarks ??= bookmarkStorage.getBookmarks().finally(() => {
        this.pendingBookmarks = undefined;
      });
      const loaded = await this.pendingBookmarks;
      this.bookmarks ??= loaded;
    }
    if (this.indexedBookmarks !== this.bookmarks) {
      this.updateIndex(this.bookmarks);
    }

    for (const [id, { segments }] of this.index) {
      if (segments.some((segment) => matchesFullSpelling(segment, normalizedQuery))) {
        matches.fullSpellingIds.push(id);
      } else if (
        normalizedQuery.length >= 2 &&
        segments.some(({ initials }) => initials.includes(normalizedQuery))
      ) {
        matches.initialIds.push(id);
      }
    }
    return matches;
  }
}
