// The site around plain notes: a landing page, figures placed as markup and
// themed by the page, the large view's markup, links to directories, the site
// header, the footer's author line, and the series. Each is off unless the
// config asks; the last test builds the example without them and finds none.
// (What only a browser can tell, that nothing overlaps and that the header
// stays put, is checked by tools/sweep.ts and tools/bounce.ts.)

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIT, build, copyBook } from "./helpers.ts";
import { inkSvg, inlineSvg, scopeCss } from "../pipeline/svg.ts";
import { resolveConfig } from "../config.ts";

const read = (file: string) => readFileSync(file, "utf8");

// A figure as a plotting library writes it: a fixed size in points, a prolog,
// metadata, ids, and its own rules for a dark system.
const FIGURE = `<?xml version="1.0" encoding="utf-8" standalone="no"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg xmlns:xlink="http://www.w3.org/1999/xlink" width="300pt" height="150pt" viewBox="0 0 300 150" xmlns="http://www.w3.org/2000/svg" version="1.1"><style>@media (prefers-color-scheme: dark){[style*="fill: #1f2328"]{fill:#e6edf3 !important}svg, [style*="stroke: #1f2328"]{stroke:#e6edf3 !important}}</style>
 <metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></metadata>
 <defs><style type="text/css">*{stroke-linejoin: round; stroke-linecap: butt}</style><clipPath id="clip0"><rect width="300" height="150"/></clipPath><path id="m1" d="M0 0L3 3"/></defs>
 <!-- a comment -->
 <g clip-path="url(#clip0)"><rect width="300" height="150" style="fill: #ffffff"/><use xlink:href="#m1" x="5" y="5" style="stroke: #1f2328"/><text x="10" y="20" style="fill: #1f2328">a &amp; b</text></g>
</svg>
`;

test("an SVG placed into a page: themed by the page, scoped, with ids of its own", () => {
  const out = inlineSvg(FIGURE, { id: "s2", label: 'Runs "before" & after' })!;
  // The root: no fixed size, the viewBox kept, full width up to its own (300pt is 400px), an image with a name.
  assert.match(out, /^<svg xmlns:xlink="[^"]+" xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 300 150" width="100%" class="note-svg sv-s2" style="max-width:400px" role="img" aria-label="Runs &quot;before&quot; &amp; after">/);
  assert.doesNotMatch(out, /<\?xml|<!DOCTYPE|<metadata|a comment|height="150pt"/);
  // The dark rules: when the reader chose dark, and when the page follows a dark system; scoped to this drawing.
  assert.ok(out.includes(`:root[data-theme="dark"] .sv-s2 [style*="fill: #1f2328"]{fill:#e6edf3 !important}`));
  assert.ok(out.includes(`@media (prefers-color-scheme: dark){:root:not([data-theme="light"]) .sv-s2 [style*="fill: #1f2328"]{fill:#e6edf3 !important}`));
  // A rule for the root is a rule for this drawing's root; the system-only form is gone.
  assert.ok(out.includes(`:root[data-theme="dark"] .sv-s2,:root[data-theme="dark"] .sv-s2 [style*="stroke: #1f2328"]{stroke:#e6edf3 !important}`));
  assert.doesNotMatch(out, /@media \(prefers-color-scheme: dark\)\{\[style/);
  // The file's other rules no longer reach the page.
  assert.ok(out.includes(`<style type="text/css">.sv-s2 *{stroke-linejoin: round; stroke-linecap: butt}</style>`));
  // Ids and every reference to them.
  assert.ok(out.includes(`<clipPath id="s2-clip0">`) && out.includes(`clip-path="url(#s2-clip0)"`));
  assert.ok(out.includes(`<path id="s2-m1"`) && out.includes(`xlink:href="#s2-m1"`));
  assert.ok(out.includes("<text x=\"10\" y=\"20\" style=\"fill: #1f2328\">a &amp; b</text>"));
  // Two drawings on one page do not share an id or a rule.
  const other = inlineSvg(FIGURE, { id: "s3", label: "" })!;
  assert.ok(other.includes(`id="s3-clip0"`) && !other.includes("s2-"));
});

test("an SVG without dark rules is placed unchanged; one that cannot scale is not placed", () => {
  const plain = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>`;
  assert.equal(inlineSvg(plain, { id: "s1", label: "A dot" }), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="100%" class="note-svg sv-s1" style="max-width:10px" role="img" aria-label="A dot"><circle cx="5" cy="5" r="4"/></svg>`);
  // A size without a viewBox gives one; neither gives nothing to scale by.
  assert.match(inlineSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>`, { id: "s1", label: "" })!, /viewBox="0 0 40 20" width="100%"/);
  assert.equal(inlineSvg(`<svg xmlns="http://www.w3.org/2000/svg"><rect width="40" height="20"/></svg>`, { id: "s1", label: "" }), undefined);
  assert.equal(inlineSvg("not an svg", { id: "s1", label: "" }), undefined);
  // Rules that are not simple are left as written rather than broken.
  assert.equal(scopeCss("@font-face{font-family:x;src:url(a.woff2)}", ".sv-s1"), "@font-face{font-family:x;src:url(a.woff2)}");
  assert.equal(scopeCss("a,b:is(c,d){x:y}", ".sv-s1"), ".sv-s1 a,.sv-s1 b:is(c,d){x:y}");
  // A mark takes the color around it: no size, hidden from assistive technology, ids of its own.
  assert.equal(inkSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path id="p" d="M0 0"/></svg>`, { id: "bl", cls: "brand-logo" }),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="ink-svg brand-logo" aria-hidden="true" focusable="false"><path id="bl-p" d="M0 0"/></svg>`);
  assert.throws(() => inkSvg("<p>no</p>", { id: "x", cls: "y" }), /not an SVG file/);
});

// The example book with everything turned on.
const SITE_CONFIG = `import { defineBook } from "bookkit/config.ts";
export default defineBook({
  bookkit: "v0.1.0", title: "Example notes", subtitle: "Two plain notes", author: "bookkit",
  repo: "https://github.com/changkun/bookkit",
  content: "docs", pages: ["01-measure.md", "02-compare.md"], home: "site/index.md",
  sources: { branch: "main", path: "example", directories: true },
  images: { inline: true, zoom: true, captions: CAPTIONS },
  header: { logo: "site/logo.svg" },
  footer: { license: LICENSE, stats: false, author: { name: "A. Author", url: "https://example.org/a" }, org: { name: "An Org", url: "https://example.org/o", mark: "site/mark.svg" } },
  series: { name: "A series", note: "Three things in order.", items: [
    { label: "1", title: "First", url: "https://example.org/1/", note: "Where it starts." },
    { label: "2", title: "Example notes", current: true },
    { label: "+", title: "Companion", url: "https://example.org/c/" },
  ] },
});
`;

function siteBook(name: string, o: { captions?: boolean; license?: string } = {}): string {
  const book = copyBook(join(KIT, "example"), name);
  mkdirSync(join(book, "site"), { recursive: true });
  writeFileSync(join(book, "book.config.ts"), SITE_CONFIG.replace("CAPTIONS", String(o.captions ?? false)).replace("LICENSE", o.license ?? "false"));
  writeFileSync(join(book, "site/index.md"), "# Example notes\n\nStart with [the first note](../docs/01-measure.md); the scripts are in [`scripts/`](../scripts/).\n\n![The runs again](../docs/figures/dark.svg)\n\n![A dot beside the landing page](dot.png)\n");
  writeFileSync(join(book, "site/dot.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64"));
  writeFileSync(join(book, "site/logo.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#000"/></svg>`);
  writeFileSync(join(book, "site/mark.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20"><path fill="currentColor" d="M0 0h30v20z"/></svg>`);
  writeFileSync(join(book, "docs/figures/dark.svg"), FIGURE);
  // A 1 x 1 PNG: an image that is not an SVG.
  writeFileSync(join(book, "docs/figures/dot.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64"));
  const note = join(book, "docs/02-compare.md");
  writeFileSync(note, read(note) + "\n![A figure with dark rules](figures/dark.svg)\n\n![A dot](figures/dot.png)\n\nIn a sentence, ![a dot](figures/dot.png) stays an image in the line.\n");
  return book;
}

test("a landing page of its own is the site's index, first in the sidebar, with its links resolved", () => {
  const b = build(siteBook("site-home"));
  assert.equal(b.status, 0, b.log);
  const home = b.read("index.html");
  assert.doesNotMatch(home, /http-equiv="refresh"/);
  assert.match(home, /<html lang="en" data-page-kind="index" data-no-toc data-theme="light">/);
  assert.match(home, /<title>Example notes<\/title>/);
  // Listed first, under its own title; the notes follow.
  assert.match(home, /<ol class="nav-list nav-front"><li><a href="\.\/index\.html" aria-current="page"><span class="nav-title">Example notes<\/span><\/a><\/li><li><a href="\.\/01-measure\.html">/);
  // Its links resolve as a note's do, from where the file is: a note, a directory, a figure.
  assert.match(home, /<a href="\.\/01-measure\.html">the first note<\/a>/);
  assert.match(home, /<a href="https:\/\/github\.com\/changkun\/bookkit\/tree\/main\/example\/scripts"><code>scripts\/<\/code><\/a>/);
  assert.match(home, /<figure class="note-fig"><button type="button" class="note-fig-open"[^>]*><svg [^>]*class="note-svg sv-s1"/);
  // An image that is not beside the notes is copied under files/, at its place in the repository.
  assert.match(home, /<img src="\.\/files\/site\/dot\.png" alt="A dot beside the landing page" loading="lazy">/);
  assert.ok(existsSync(join(b.out, "files/site/dot.png")));
  // The notes are listed, then the series in full; the pager leads on.
  assert.match(home, /<nav class="book-toc"[^>]*><section class="bt-part"><ol><li><a href="\.\/01-measure\.html">/);
  assert.match(home, /<section class="series series-block" aria-label="Series: A series"><h2 id="series" class="unnumbered">A series<\/h2><p class="series-note">Three things in order\.<\/p><ol><li><a class="series-item" href="https:\/\/example\.org\/1\/"><span class="series-label">1<\/span><span class="series-title">First<\/span><\/a><span class="series-item-note">Where it starts\.<\/span><\/li><li class="series-current" aria-current="true"><span class="series-item"><span class="series-label">2<\/span><span class="series-title">Example notes<\/span><\/span><\/li>/);
  assert.match(home, /<a class="pager-next" href="\.\/01-measure\.html">/);
  // The landing page has the series in full, so not the strip as well.
  assert.doesNotMatch(home, /series-strip/);
  assert.match(b.read("01-measure.html"), /<a class="pager-prev" href="\.\/index\.html">/);
  // A landing page and an index.md among the pages cannot both be the index.
  assert.throws(() => resolveConfig({ home: "site/index.md" }), /home is the landing page of a book of plain notes/);
});

test("figures of a note: SVG as markup, other images as images, a caption and a large view when asked", () => {
  const b = build(siteBook("site-figures"));
  assert.equal(b.status, 0, b.log);
  const note = b.read("02-compare.html");
  // The SVG is in the page, in a figure, in the button that opens it large; nothing is copied for it.
  assert.match(note, /<figure class="note-fig"><button type="button" class="note-fig-open" aria-haspopup="dialog" title="Open the figure large"><svg [^>]*viewBox="0 0 300 150" width="100%" class="note-svg sv-s1" style="max-width:400px" role="img" aria-label="A figure with dark rules">/);
  assert.ok(note.includes(`:root[data-theme="dark"] .sv-s1 [style*="fill: #1f2328"]{fill:#e6edf3 !important}`));
  assert.ok(note.includes(`clip-path="url(#s1-clip0)"`));
  assert.ok(!existsSync(join(b.out, "figures/dark.svg")));
  // A PNG stays an <img>, in a figure too; an image inside a sentence stays in its line.
  assert.match(note, /<figure class="note-fig"><button type="button" class="note-fig-open"[^>]*><img src="\.\/figures\/dot\.png" alt="A dot" loading="lazy"><\/button><\/figure>/);
  assert.match(note, /<p>In a sentence, <img src="\.\/figures\/dot\.png" alt="a dot"> stays an image in the line\.<\/p>/);
  assert.doesNotMatch(note, /<figcaption>/);
  // The page loads the second script, which holds the large view; every address is relative.
  assert.match(note, /<script type="module" src="\.\/assets\/site\.js\?v=\w+"><\/script>/);
  assert.match(b.read("assets/site.js"), /note-fig-open/);
  assert.doesNotMatch(note, /(href|src)="\/[^"]/);
  // Captions: the alt text under the figure.
  const c = build(siteBook("site-captions", { captions: true }));
  assert.match(c.read("02-compare.html"), /<\/svg><\/button><figcaption>A figure with dark rules<\/figcaption><\/figure>/);
  assert.throws(() => resolveConfig({ content: "docs", pages: ["a.md"], images: { inline: true } }), /images needs sources/);
});

test("the site header, the footer's author line, and the series strip on every page", () => {
  const b = build(siteBook("site-shell"));
  assert.equal(b.status, 0, b.log);
  const note = b.read("01-measure.html");
  // The header: logo and name, the repository, the search, three theme buttons; light until the reader chooses.
  assert.match(note, /<header class="topbar topbar-site">/);
  assert.match(note, /<a class="brand" href="\.\/index\.html"><svg [^>]*class="ink-svg brand-logo" aria-hidden="true" focusable="false"><circle[^>]*\/><\/svg><span class="brand-name">Example notes<\/span><\/a>/);
  assert.match(note, /<a class="repo-btn" href="https:\/\/github\.com\/changkun\/bookkit" aria-label="Repository on GitHub"/);
  assert.match(note, /<button class="search-btn" type="button" aria-label="Search the book"/);
  assert.match(note, /<div class="theme-switch" role="group" aria-label="Theme"><button type="button" data-theme-set="light" aria-pressed="true" aria-label="Light theme"[^>]*>.*?<\/button><button type="button" data-theme-set="dark" aria-pressed="false" aria-label="Dark theme"[^>]*>.*?<\/button><button type="button" data-theme-set="system" aria-pressed="false" aria-label="Follow the system's theme"/);
  assert.doesNotMatch(note, /class="theme-btn"/);
  // "theme" is shared with pages whose switch has two states, so "system" is never written there.
  assert.ok(note.includes(`<script>try{var s=localStorage,t=s.getItem("theme")||(s.getItem("theme-system")?"system":"light");document.documentElement.dataset.theme=t==="dark"||t==="system"?t:"light"}catch(e){}</script>`));
  assert.doesNotMatch(b.read("assets/site.js"), /setItem\("theme","system"\)/);
  assert.match(b.read("assets/site.js"), /removeItem\("theme"\)/);
  // The footer: who wrote it, the page's own source, and no copyright line without a license.
  assert.match(note, /<footer class="site-footer site-footer-by"><div class="foot-by"><a class="foot-author" href="https:\/\/example\.org\/a">A\. Author<\/a> · <a class="foot-org" href="https:\/\/example\.org\/o"><svg [^>]*class="ink-svg org-mark"[^>]*>.*?<\/svg>An Org<\/a><\/div><div class="foot-links"><a href="https:\/\/github\.com\/changkun\/bookkit\/blob\/main\/example\/docs\/01-measure\.md">Source of this page<\/a> · <a href="https:\/\/github\.com\/changkun\/bookkit\/issues\/new[^"]*">Report an issue with this page<\/a><\/div><\/footer>/);
  assert.doesNotMatch(note, /©/);
  // The series, compact: the current one marked and not a link.
  const strip = /<nav class="series series-strip" aria-label="Series: A series"><span class="series-name">A series<\/span><ol><li><a class="series-item" href="https:\/\/example\.org\/1\/"><span class="series-label">1<\/span><span class="series-title">First<\/span><\/a><\/li><li class="series-current" aria-current="true"><span class="series-item"><span class="series-label">2<\/span><span class="series-title">Example notes<\/span><\/span><\/li><li><a class="series-item" href="https:\/\/example\.org\/c\/"><span class="series-label">\+<\/span><span class="series-title">Companion<\/span><\/a><\/li><\/ol><\/nav>/;
  assert.match(note, strip);
  // A source page sits in the same shell: the file's path as its title, the link out, the header, the strip.
  const src = b.read("src/scripts/spread.py.html");
  assert.match(src, /<title>scripts\/spread\.py · Example notes<\/title>/);
  assert.match(src, /<h1 id="top" class="source-title"><code>scripts\/spread\.py<\/code><\/h1>/);
  assert.match(src, /<a class="source-out" href="https:\/\/github\.com\/changkun\/bookkit\/blob\/main\/example\/scripts\/spread\.py">View on GitHub<\/a>/);
  assert.match(src, /<header class="topbar topbar-site">/);
  assert.match(src, strip);
  assert.match(src, /<a href="https:\/\/github\.com\/changkun\/bookkit\/blob\/main\/example\/scripts\/spread\.py">Source of this page<\/a>/);
  // With a license, the copyright line names the author.
  const l = build(siteBook("site-license", { license: `{ name: "MIT", url: "https://opensource.org/license/mit" }` }));
  assert.match(l.read("01-measure.html"), /An Org<\/a> · © 2026 A\. Author · <a href="https:\/\/opensource\.org\/license\/mit" rel="license">MIT<\/a><\/div>/);
});

test("none of it is there unless the config asks", () => {
  const b = build(copyBook(join(KIT, "example"), "site-off"));
  assert.equal(b.status, 0, b.log);
  const note = b.read("01-measure.html");
  assert.match(note, /<html lang="en" data-page-kind="front">/);
  assert.match(note, /<header class="topbar">/);
  assert.match(note, /<button class="theme-btn" type="button"/);
  assert.ok(note.includes(`<script>try{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch(e){}</script>`));
  assert.match(note, /<p><img src="\.\/figures\/runs\.svg" alt="The five runs/);
  assert.doesNotMatch(note, /site\.js|note-fig|theme-switch|series|foot-by|repo-btn/);
  assert.ok(!existsSync(join(b.out, "assets/site.js")));
  assert.match(b.read("index.html"), /http-equiv="refresh"/);
  // A directory link is still an error without the key.
  const book = copyBook(join(KIT, "example"), "site-off-dir");
  writeFileSync(join(book, "docs/02-compare.md"), read(join(book, "docs/02-compare.md")) + "\n[the scripts](../scripts/)\n");
  const strict = build(book);
  assert.equal(strict.status, 1);
  assert.match(strict.log, /link to \.\.\/scripts\/: it is a directory, and only a file can be shown; link a file in it, or set sources\.directories/);
});
