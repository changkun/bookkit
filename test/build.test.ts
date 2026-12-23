// Whole builds: the test book (test/fixtures/classic: a book.yml, front
// matter, briefs, a figure, a bibliography) under the config keys that change
// what is built and checked, and the hooks, each at its place.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES, KIT, build, copyBook } from "./helpers.ts";

const CLASSIC = join(FIXTURES, "classic");
const config = (book: string, body: string) => writeFileSync(join(book, "book.config.ts"), body);
const read = (file: string) => readFileSync(file, "utf8");

test("the test book builds strictly with every default", () => {
  const book = copyBook(CLASSIC, "classic-default");
  const b = build(book);
  assert.equal(b.status, 0, b.log);
  assert.match(b.log, /built en: 6 pages \(2 chapters: 1 draft, 1 done\), 1 cited works/);
  const ch = b.read("en/part/01-waves.html");
  // Numbering, the brief, the figure with its static SVG, the citation and its reference list.
  assert.match(ch, /<h1 id="sec-waves">Waves<\/h1>\n<section class="brief" aria-label="In brief">/);
  assert.match(ch, /<h2 id="sec-waves-frequency"><span class="sec-num">1\.1<\/span>/);
  assert.match(ch, /<figure class="figure" id="fig-wave"><div class="fig" data-figure="demo-wave"[^>]*data-params="\{&quot;freq&quot;:3\}"/);
  assert.match(ch, /<svg class="fig-svg" viewBox="0 0 660 /);
  assert.match(ch, /<span class="fig-num">Figure 1\.1<\/span>/);
  assert.match(ch, /<section class="references"><h2 id="references"/);
  assert.match(ch, /<p class="status-line status-draft"/);
  // The shell: canonical link, web font, license, and the counter, as the books on changkun.de have them.
  assert.match(ch, /<link rel="canonical" href="https:\/\/example\.org\/test-book\/en\/part\/01-waves\.html">/);
  assert.match(ch, /fonts\.googleapis\.com\/css2\?family=Inter/);
  assert.match(ch, /© 2026 bookkit · <a href="https:\/\/creativecommons\.org\/licenses\/by-nc-sa\/4\.0\/" rel="license">CC BY-NC-SA 4\.0<\/a>/);
  assert.match(ch, /urlstat-page-pv/);
  // Cross-references across chapters; the part page's and the landing page's lists; the bibliography's backlinks.
  assert.match(b.read("en/part/02-more.html"), /<a class="xref" href="\.\.\/\.\.\/en\/part\/01-waves\.html#sec-waves-frequency">Section 1\.1<\/a>/);
  assert.match(b.read("en/part/index.html"), /<ol class="part-chapters"><li><a href="\.\.\/\.\.\/en\/part\/01-waves\.html">/);
  assert.match(b.read("en/index.html"), /<nav class="book-toc" aria-label="Table of contents"><section class="bt-part"><h3><a href="\.\.\/en\/part\/index\.html"><span class="bt-num">Part I<\/span>The Part<\/a><\/h3>/);
  assert.match(b.read("en/bibliography.html"), /<li id="ref-chu2005preference">/);
  // The root forwards to the first edition; the page script and one chunk per figure are bundled.
  assert.match(b.read("index.html"), /url=en\/index\.html/);
  assert.ok(existsSync(join(b.out, "assets/main.js")));
  assert.ok(readdirSync(join(b.out, "assets/chunks")).some((f) => /^demo-wave-[A-Z0-9]{8}\.js$/.test(f)));
  assert.ok(existsSync(join(b.out, "assets/katex/katex.min.css")));
  assert.ok(existsSync(join(b.out, "assets/favicon.svg")));
  // The engine's stylesheet, with nothing after it.
  assert.doesNotMatch(b.read("assets/book.css"), /The book's theme/);
});

test("chunk names do not depend on where the book or the engine is", () => {
  // The same book, built from a directory one level deeper (as from .cache/snapshot).
  const a = copyBook(CLASSIC, "classic-here");
  const deep = copyBook(CLASSIC, "classic-there/deeper");
  const names = (b: ReturnType<typeof build>) => readdirSync(join(b.out, "assets/chunks")).sort();
  const A = build(a), B = build(deep);
  assert.equal(A.status, 0, A.log);
  assert.equal(B.status, 0, B.log);
  assert.deepEqual(names(A), names(B));
  assert.equal(A.read("assets/main.js"), B.read("assets/main.js"));
});

test("engineAt names the engine's modules as files of the book, and refuses to shadow one", () => {
  const book = copyBook(CLASSIC, "classic-engine-at");
  // Chunk contents with the hashes in chunk names taken out, and one page without its build stamp.
  const chunks = (b: ReturnType<typeof build>) => {
    const names = readdirSync(join(b.out, "assets/chunks")).sort();
    return { names, bodies: names.map((f) => b.read(`assets/chunks/${f}`).replace(/-[A-Z0-9]{8}\.js/g, "-HASH.js")).sort(), page: b.read("en/part/01-waves.html").replace(/\?v=\w+/g, "") };
  };
  const plain = build(book);
  assert.equal(plain.status, 0, plain.log);
  const before = chunks(plain);
  config(book, `export default { bookkit: "v0.1.0", engineAt: "src" };\n`);
  const named = build(book);
  assert.equal(named.status, 0, named.log);
  const after = chunks(named);
  // The same chunks with the same contents, under names hashed from other module paths.
  assert.notDeepEqual(after.names, before.names);
  assert.deepEqual(after.bodies, before.bodies);
  assert.equal(after.page, before.page);
  // A file of the book where an engine module would be named: the build says which.
  mkdirSync(join(book, "src/figures/lib"), { recursive: true });
  writeFileSync(join(book, "src/figures/lib/svg.ts"), "export const mine = 1;\n");
  const shadow = build(book);
  assert.notEqual(shadow.status, 0);
  assert.match(shadow.log, /engineAt: "src" names the engine's figures\/lib\/svg\.ts as src\/figures\/lib\/svg\.ts, and the book has a file of its own there/);
});

test("a chapter without a brief fails the strict build, unless the book turns the check off", () => {
  const book = copyBook(CLASSIC, "classic-brief");
  const ch = join(book, "en/part/02-more.md");
  writeFileSync(ch, read(ch).replace(/brief:\n  ideas: \[.*\]\n/, ""));
  const strict = build(book);
  assert.equal(strict.status, 1);
  assert.match(strict.log, /en\/part\/02-more\.md: no brief in the front matter/);
  assert.ok(!existsSync(strict.out), "a strict build that fails writes nothing");
  const lenient = build(book, "--lenient");
  assert.equal(lenient.status, 0, lenient.log);
  assert.ok(existsSync(join(lenient.out, "en/part/02-more.html")));
  config(book, `export default { bookkit: "v0.1.0", checks: { brief: false } };\n`);
  const off = build(book);
  assert.equal(off.status, 0, off.log);
});

test("the status check is off by default and, when on, wants a known status in every chapter", () => {
  const book = copyBook(CLASSIC, "classic-status");
  const ch = join(book, "en/part/02-more.md");
  writeFileSync(ch, read(ch).replace("status: done\n", "status: finished\n"));
  assert.equal(build(book).status, 0);
  config(book, `export default { bookkit: "v0.1.0", checks: { status: true } };\n`);
  const on = build(book);
  assert.equal(on.status, 1);
  assert.match(on.log, /en\/part\/02-more\.md: the front matter must give a status \(outline, draft, review, done\), not "finished"/);
});

test("the shell follows the config: canonical link, font, footer, title number, stylesheet, theme", () => {
  const book = copyBook(CLASSIC, "classic-shell");
  config(book, `export default {
  bookkit: "v0.1.0", canonical: false, fonts: false, titleNumber: true,
  footer: { year: "2027", license: { name: "MIT", url: "https://opensource.org/license/mit" }, stats: false },
  theme: { accent: "#0f6b5c", dark: { accent: "#7fd1c1" } },
};\n`);
  const b = build(book);
  assert.equal(b.status, 0, b.log);
  const ch = b.read("en/part/01-waves.html");
  assert.doesNotMatch(ch, /rel="canonical"/);
  assert.doesNotMatch(ch, /fonts\.googleapis/);
  assert.match(ch, /© 2027 bookkit · <a href="https:\/\/opensource\.org\/license\/mit" rel="license">MIT<\/a>/);
  assert.doesNotMatch(ch, /urlstat/);
  assert.match(ch, /<h1 id="sec-waves"><span class="chapter-num">Chapter 1<\/span>Waves<\/h1>/);
  const css = b.read("assets/book.css");
  assert.match(css, /\/\* The book's theme \(book\.config\.ts\)\. \*\/\n:root \{\n  --accent: #0f6b5c;\n\}/);
  assert.match(css, /:root\[data-theme="dark"\] \{\n  --accent: #7fd1c1;\n\}/);
  // A book's own stylesheet is copied byte for byte, and the theme does not apply to it.
  writeFileSync(join(book, "own.css"), "body { color: red; }\n");
  config(book, `export default { bookkit: "v0.1.0", stylesheet: "own.css", theme: { accent: "#000000" } };\n`);
  assert.equal(build(book).read("assets/book.css"), "body { color: red; }\n");
});

test("hooks run at their places, in the order the config lists them", () => {
  const book = copyBook(CLASSIC, "classic-hooks");
  writeFileSync(join(book, "extra.ts"), `export function mount() { document.documentElement.dataset.bookClient = "yes"; }\n`);
  config(book, `import { writeFileSync } from "node:fs";
const seen: string[] = [];
export default {
  bookkit: "v0.1.0",
  client: "extra.ts",
  flags: ["--stamp"],
  hooks: [{
    setup(ctx) { seen.push("setup:" + ctx.has("--stamp") + ":" + ctx.figures.size); },
    source: (src, page) => page.file === "en/a-notes.md" ? src + "\\nAdded before parsing, with math $b^2$.\\n" : src,
    briefBox: (html, page) => page.kind === "index" ? html.replace(">In brief<", ">This book<") : html,
    page(r, ed) { if (r.page.kind === "chapter") r.body = r.body.replace(/<\\/h1>\\n/, (h) => h + '<p class="hooked" data-lang="' + ed.lang + '">after the title</p>\\n'); },
    edition(ed) { seen.push("edition:" + ed.rendered.size + ":" + /class="references"/.test(ed.rendered.get("en/part/01-waves.html").body) + ":" + /part-chapters/.test(ed.rendered.get("en/part/index.html").body)); },
    tocEntry: (page) => page.num === "2" ? '<span class="starred"></span>' : "",
    html: (html, page) => html.replace("</body>", "<!-- " + page.href + " -->\\n</body>"),
    write(ctx, editions) { writeFileSync(ctx.out + "/hooks.txt", seen.concat("write:" + editions.length).join("\\n")); },
    virtual: { "book-words": () => ({ contents: 'export const WORD = "from a virtual module";', resolveDir: "." }) },
    bundle(options) { options.banner = { js: "/* bundled by the test book */" }; },
  }, {
    page(r) { if (r.page.kind === "chapter") r.body = r.body.replace('class="hooked"', 'class="hooked second"'); },
  }],
};\n`);
  const b = build(book, "--stamp");
  assert.equal(b.status, 0, b.log);
  assert.equal(b.read("hooks.txt"), "setup:true:1\nedition:6:true:false\nwrite:1");
  assert.match(b.read("en/a-notes.html"), /Added before parsing, with math <span class="katex">/);
  assert.match(b.read("en/index.html"), /<p class="brief-head">This book<\/p>/);
  assert.match(b.read("en/part/index.html"), /<p class="brief-head">In brief<\/p>/);
  // The page hook runs after the brief is placed and before the reference lists; the second hook sees the first's work.
  assert.match(b.read("en/part/01-waves.html"), /<h1 id="sec-waves">Waves<\/h1>\n<p class="hooked second" data-lang="en">after the title<\/p>\n<section class="brief"/);
  assert.match(b.read("en/index.html"), /<span>More<span class="starred"><\/span><\/span>/);
  assert.match(b.read("en/part/02-more.html"), /<!-- en\/part\/02-more\.html -->\n<\/body>/);
  const js = b.read("assets/main.js");
  assert.match(js, /^\/\* bundled by the test book \*\//);
  assert.match(js, /bookClient/);
  // A flag the config does not name is refused, not ignored.
  const typo = build(book, "--stmap");
  assert.equal(typo.status, 1);
  assert.match(typo.log, /unknown option --stmap/);
});

test("--only builds one edition and refuses one the book does not have", () => {
  const book = copyBook(CLASSIC, "classic-only");
  assert.equal(build(book, "--only", "en").status, 0);
  const none = build(book, "--only", "zh");
  assert.equal(none.status, 1);
  assert.match(none.log, /no edition "zh"/);
});

test("the engine's own files are where the tests expect them", () => {
  for (const f of ["bin/bookkit.ts", "build.ts", "dev.ts", "config.ts", "client/main.ts", "styles/book.css", "tools/migrate.ts"]) assert.ok(existsSync(join(KIT, f)), f);
});

test("<!--UPDATED--> on the landing page links the changelog with the date of its first entry", () => {
  const book = copyBook(CLASSIC, "classic-changelog");
  const add = (file: string, from: string | RegExp, to: string) => { const s = read(join(book, file)); assert.notEqual(s.replace(from, to), s); writeFileSync(join(book, file), s.replace(from, to)); };
  add("en/index.md", /\n*$/, "\n\n<!--UPDATED-->\n");
  // The marker needs the page.
  const none = build(book);
  assert.notEqual(none.status, 0);
  assert.match(none.log, /<!--UPDATED--> needs a page changelog\.md/);
  // The page, and the link with its first date.
  add("en/book.yml", /back:\n/, "back:\n  - changelog.md\n");
  writeFileSync(join(book, "en/changelog.md"), "# Changelog\n\n## December 23, 2026\n\n- One.\n\n## December 1, 2026\n\n- Two.\n");
  const b = build(book);
  assert.equal(b.status, 0, b.log);
  assert.match(b.read("en/index.html"), /<p class="book-updated"><a href="\.\.\/en\/changelog\.html"><span class="bu-name">Changelog<\/span><span class="bu-date">last updated December 23, 2026<\/span><\/a><\/p>/);
  // An entry must open with its date.
  add("en/changelog.md", "## December 23, 2026", "## The latest");
  const undated = build(book);
  assert.notEqual(undated.status, 0);
  assert.match(undated.log, /must open with the date/);
});
