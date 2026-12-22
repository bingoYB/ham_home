/** Parts of a page that say nothing about its subject. */
const NOISE = [
  "script", "style", "noscript", "template", "svg", "iframe", "nav", "header", "footer", "aside", "form", "dialog", "button",
  "[role=navigation]", "[aria-hidden=true]", "[hidden]",
].join(",");
const PARAGRAPHS = "p, blockquote, pre, dd";
const MIN_PARAGRAPH_LENGTH = 20;
/** Main text shorter than this is taken for a wrong guess at where the main text is. */
const MIN_TEXT_LENGTH = 200;
const MAX_HEADINGS = 8;

const clean = (text: string | null | undefined): string => (text ?? "").replace(/\s+/g, " ").trim();

function readMeta(doc: Document, names: readonly string[]): string {
  for (const name of names) {
    const content = clean(doc.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute("content"));
    if (content) return content;
  }
  return "";
}

/** Menus and "related pages" that are not marked as navigation: lists made mostly of links. */
function removeLinkLists(root: Element): void {
  for (const list of root.querySelectorAll("ul, ol, menu, table")) {
    const linked = [...list.querySelectorAll("a")].reduce((length, link) => length + clean(link.textContent).length, 0);
    if (linked > clean(list.textContent).length / 2) list.remove();
  }
}

function readMainText(root: Element): string {
  const paragraphs = [...root.querySelectorAll(PARAGRAPHS)]
    .map((element) => clean(element.textContent))
    .filter((text) => text.length >= MIN_PARAGRAPH_LENGTH)
    .join("\n");
  return paragraphs.length >= MIN_TEXT_LENGTH ? paragraphs : clean(root.textContent);
}

/**
 * What a page is about besides its title, in at most `maxLength` characters:
 * its description, its headings and the start of its main text. Menus and
 * footers are left out. In many pages they come first, where they cost a model
 * time and small models summarize them in place of the article. Changes `doc`.
 *
 * Example:
 * ```ts
 * extractPageText(new DOMParser().parseFromString(html, "text/html"), 1200);
 * ```
 */
export function extractPageText(doc: Document, maxLength: number): string {
  const description = readMeta(doc, ["description", "og:description", "twitter:description"]);
  doc.querySelectorAll(NOISE).forEach((element) => element.remove());
  if (doc.body) removeLinkLists(doc.body);

  const title = clean(doc.title);
  const headings = [...doc.querySelectorAll("h1, h2")]
    .map((element) => clean(element.textContent))
    // Whoever gets the text knows the title. Small models repeat it when they see it twice.
    .filter((heading) => heading && !title.includes(heading));
  const main = doc.querySelector("main, article, [role=main]");
  let text = main ? readMainText(main) : "";
  if (text.length < MIN_TEXT_LENGTH && doc.body) text = readMainText(doc.body);

  return [
    // Many pages open with their own description.
    text.includes(description.slice(0, 40)) ? "" : description,
    headings.slice(0, MAX_HEADINGS).join(" / "),
    text,
  ].filter(Boolean).join("\n").slice(0, maxLength);
}

/**
 * The start of a page saved as Markdown, as plain text: link addresses, images
 * and markup would only take up room.
 *
 * Example:
 * ```ts
 * excerptMarkdown("# Hooks\n\nSee [the guide](https://react.dev).", 100); // "Hooks See the guide."
 * ```
 */
export function excerptMarkdown(markdown: string, maxLength: number): string {
  return clean(
    markdown
      // Markup is shorter than the text it surrounds in all but broken pages.
      .slice(0, maxLength * 5)
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/<[^>]+>/g, " ")
      .replace(/[#*`>|]+/g, " "),
  ).slice(0, maxLength);
}
