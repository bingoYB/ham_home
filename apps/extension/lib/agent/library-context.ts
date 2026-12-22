import type { LocalBookmark, LocalCategory } from "@/types";
import { getCategoryPath } from "@/utils/bookmark-utils";
import type { BatchFields } from "./bookmark-batch-output";
import { matchCategoryByName } from "./category-utils";

/** Puts what a text mentions before anything that is only used often. */
const MENTIONED = 1_000_000;

export interface PickOptions {
  /** What the request is about. */
  text: string;
  limit: number;
}

/**
 * Whether a lower-case text speaks of `name`. Latin names count as whole words
 * only: "go" is not in "google".
 */
function mentions(text: string, name: string): boolean {
  const word = name.trim().toLowerCase();
  if (!word) return false;
  const isLatin = (character: string | undefined) => !!character && /[a-z0-9]/.test(character);
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    const cutsWord =
      (isLatin(text[at - 1]) && isLatin(word[0])) || (isLatin(text[at + word.length]) && isLatin(word.at(-1)));
    if (!cutsWord) return true;
  }
  return false;
}

/**
 * The categories and tags of the library, as far as a batch of AI requests
 * needs them: which to offer with a request, and how to spell them. A library
 * can have a thousand tags, and sending them all with every request would cost
 * more than the pages. Learns from each answer, so that later requests are
 * offered the names earlier ones brought in.
 *
 * Example:
 * ```ts
 * const library = new LibraryContext(categories, bookmarks);
 * library.pickTags({ text: "React Hooks guide", limit: 40 }); // ["React", …]
 * ```
 */
export class LibraryContext {
  private readonly categoryUse = new Map<string, number>();
  private readonly tagUse = new Map<string, number>();
  /** The spelling in use of each tag, by its lower-case form. */
  private readonly tagSpelling = new Map<string, string>();
  /** Categories AI came up with that do not exist yet. */
  private readonly proposed = new Set<string>();

  constructor(
    private known: readonly LocalCategory[],
    bookmarks: ReadonlyArray<Pick<LocalBookmark, "tags" | "categoryId">>,
    /** Tags the user set up in the settings. They are offered before those that are only used often. */
    private readonly presetTags: readonly string[] = [],
  ) {
    for (const { tags, categoryId } of bookmarks) {
      if (categoryId) this.categoryUse.set(categoryId, (this.categoryUse.get(categoryId) ?? 0) + 1);
      this.countTags(tags);
    }
    for (const tag of presetTags) this.tagSpelling.set(tag.toLowerCase(), tag);
  }

  get categories(): LocalCategory[] {
    return [...this.known];
  }

  addCategories(created: readonly LocalCategory[]): void {
    this.known = [...this.known, ...created];
  }

  /** The categories to choose from. When there are too many, those the text mentions and those used most stay. */
  pickCategories({ text, limit }: PickOptions): LocalCategory[] {
    if (this.known.length <= limit) return this.categories;
    const lowerText = text.toLowerCase();
    const score = ({ id, name }: LocalCategory) =>
      (mentions(lowerText, name) ? MENTIONED : 0) + (this.categoryUse.get(id) ?? 0);
    const scores = new Map(this.known.map((category) => [category, score(category)]));
    const kept = new Set([...this.known].sort((a, b) => scores.get(b)! - scores.get(a)!).slice(0, limit));
    return this.known.filter((category) => kept.has(category));
  }

  /** `pickCategories` as paths such as "Design > Inspiration", with those that AI came up with. */
  pickCategoryPaths(options: PickOptions): string[] {
    const byId = new Map(this.known.map((category) => [category.id, category]));
    const paths = this.pickCategories(options).map(({ id, name }) => getCategoryPath(id, byId, name));
    return [...new Set([...paths, ...this.proposed])];
  }

  /**
   * The tags to offer: those the text mentions, then the user's own, then those
   * used most. `mentionedOnly` offers the first only: small models copy whatever they see.
   */
  pickTags({ text, limit, mentionedOnly = false }: PickOptions & { mentionedOnly?: boolean }): string[] {
    const lowerText = text.toLowerCase();
    const byUse = [...this.tagUse].sort(([, a], [, b]) => b - a).map(([tag]) => tag);
    const all = [...this.presetTags, ...byUse];
    const mentioned = all.filter((tag) => mentions(lowerText, tag));
    return [...new Set([...mentioned, ...(mentionedOnly ? [] : all)])].slice(0, limit);
  }

  /** Takes in an answer, and returns it with the tags spelled as they are in the library. */
  learn(fields: BatchFields): BatchFields {
    const { category, tags } = fields;
    if (category && !matchCategoryByName(category, this.known).matched) this.proposed.add(category);
    return tags ? { ...fields, tags: this.countTags(tags) } : fields;
  }

  private countTags(tags: readonly string[]): string[] {
    return tags.map((tag) => {
      const key = tag.toLowerCase();
      const spelling = this.tagSpelling.get(key) ?? tag;
      this.tagSpelling.set(key, spelling);
      this.tagUse.set(spelling, (this.tagUse.get(spelling) ?? 0) + 1);
      return spelling;
    });
  }
}
