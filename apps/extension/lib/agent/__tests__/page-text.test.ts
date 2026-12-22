// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { excerptMarkdown, extractPageText } from "../page-text";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
const sentence = (topic: string) => `This paragraph explains ${topic} in enough words to count as text of the page.`;
const article = ["effects", "state", "refs", "context"].map((topic) => `<p>${sentence(topic)}</p>`).join("");

describe("extractPageText", () => {
  it("starts with the description and the headings and leaves the title out", () => {
    const text = extractPageText(
      parse(`<title>Hooks – React</title><meta name="description" content="A guide to hooks.">
        <main><h1>Hooks</h1><h2>Rules of hooks</h2>${article}</main>`),
      1000,
    );
    expect(text.split("\n").slice(0, 3)).toEqual(["A guide to hooks.", "Rules of hooks", sentence("effects")]);
  });

  it("does not repeat a description the text opens with", () => {
    const text = extractPageText(
      parse(`<meta property="og:description" content="${sentence("effects")}"><article>${article}</article>`),
      1000,
    );
    expect(text.split("\n")[0]).toBe(sentence("effects"));
    expect(text.match(/explains effects/g)).toHaveLength(1);
  });

  it("leaves out menus, footers, scripts and lists of links", () => {
    const menu = ["Home", "Pricing", "Blog"].map((name) => `<li><a href="/">${name}</a></li>`).join("");
    const text = extractPageText(
      parse(`<header>Site name</header><nav>Navigation</nav><div class="menu"><ul>${menu}</ul></div>
        ${article}<ul><li>${sentence("lists")}</li></ul>
        <aside>Related pages</aside><footer>All rights reserved</footer><script>track()</script>`),
      1000,
    );
    expect(text).toContain(sentence("context"));
    for (const noise of ["Site name", "Navigation", "Pricing", "Related pages", "All rights reserved", "track()"]) {
      expect(text).not.toContain(noise);
    }
  });

  it("reads the whole page when what is marked as the main part says too little", () => {
    const text = extractPageText(parse(`<main><p>Loading the page, please wait a moment.</p></main><div>${article}</div>`), 1000);
    expect(text).toContain(sentence("state"));
  });

  it("reads pages without paragraphs, and returns nothing for empty ones", () => {
    expect(extractPageText(parse("<div>A page about\n  bookmark management.</div>"), 1000)).toBe("A page about bookmark management.");
    expect(extractPageText(parse(""), 1000)).toBe("");
  });

  it("returns no more than it is asked for", () => {
    expect(extractPageText(parse(article), 100)).toHaveLength(100);
  });
});

describe("excerptMarkdown", () => {
  it("keeps the words and drops the markup, images and addresses", () => {
    expect(
      excerptMarkdown("# Hooks\n\n![logo](https://x.test/a.png)\n\nSee **the** [guide](https://react.dev/learn) for `useState`.", 200),
    ).toBe("Hooks See the guide for useState .");
  });

  it("returns no more than it is asked for", () => {
    expect(excerptMarkdown("word ".repeat(500), 50).length).toBeLessThanOrEqual(50);
  });
});
