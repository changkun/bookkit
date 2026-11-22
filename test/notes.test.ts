// A book of plain notes, and the pages that show source files: the example
// book (example/) built as it is, then copies of it with the links a strict
// build must refuse.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIT, build, copyBook } from "./helpers.ts";
import { loadPlainBook } from "../pipeline/book.ts";
import { resolveConfig } from "../config.ts";
import { sourceLanguage } from "../pipeline/sources.ts";

const EXAMPLE = join(KIT, "example");
const read = (file: string) => readFileSync(file, "utf8");

test("the example book builds strictly: two notes at the site's root, no book.yml, no front matter", () => {
  const book = copyBook(EXAMPLE, "example");
  const b = build(book);
  assert.equal(b.status, 0, b.log);
  assert.match(b.log, /built en: 2 pages, 0 cited works, 1 source files/);
  const first = b.read("01-measure.html");
  // Unnumbered: the note writes its own number, and sections get none.
  assert.match(first, /<h1 id="top">1\. A mean and its spread<\/h1>/);
  assert.match(first, /<h2 id="the-mean">The mean /);
  assert.doesNotMatch(first, /class="sec-num"/);
  assert.doesNotMatch(first, /class="brief"/);
  // Plain Markdown: a table, a fenced block highlighted at build time, an indented block, math.
  assert.match(first, /<div class="table-wrap"><table>/);
  assert.match(first, /<pre><code class="language-sh">python3 scripts\/spread\.py/);
  assert.match(first, /<pre><code>mean 4\.12, interval 3\.95 to 4\.29/);
  assert.match(first, /class="katex"/);
  // The sidebar lists the notes; the pager leads to the next one; the root forwards to the first.
  assert.match(first, /<nav id="sidebar"[^>]*><ol class="nav-list nav-front"><li><a href="\.\/01-measure\.html" aria-current="page">/);
  assert.match(first, /<a class="pager-next" href="\.\/02-compare\.html">/);
  assert.match(b.read("index.html"), /url=01-measure\.html/);
  // The config's own title, license, and theme.
  assert.match(first, /<title>1\. A mean and its spread · Example notes<\/title>/);
  assert.match(first, /rel="license">MIT<\/a>/);
  assert.doesNotMatch(first, /Bibliography/);
  assert.match(b.read("assets/book.css"), /--accent: #0f6b5c;/);
});

test("links of a note: to another note, to an image beside it, to a source file", () => {
  const book = copyBook(EXAMPLE, "example-links");
  const b = build(book);
  assert.equal(b.status, 0, b.log);
  const first = b.read("01-measure.html"), second = b.read("02-compare.html");
  // Another note: its page, not the Markdown file.
  assert.match(first, /<a href="\.\/02-compare\.html">the second note<\/a>/);
  assert.match(second, /<a href="\.\/01-measure\.html">The first note<\/a>/);
  // An image beside the notes: copied to the same place in the site.
  assert.match(first, /<img src="\.\/figures\/runs\.svg" alt="The five runs/);
  assert.equal(b.read("figures/runs.svg"), read(join(book, "docs/figures/runs.svg")));
  // A file outside docs/: a page of the site, with the fragment kept.
  assert.match(first, /<a href="\.\/src\/scripts\/spread\.py\.html"><code>scripts\/spread\.py<\/code><\/a>/);
  assert.match(first, /<a href="\.\/src\/scripts\/spread\.py\.html#L20"><code>interval<\/code><\/a>/);
  const src = b.read("src/scripts/spread.py.html");
  assert.match(src, /<html lang="en" data-page-kind="source" data-no-toc>/);
  assert.match(src, /<h1 id="top" class="source-title"><code>scripts\/spread\.py<\/code><\/h1>/);
  // The link out names the file where it is in the repository (the book sits in example/).
  assert.match(src, /<a class="source-out" href="https:\/\/github\.com\/changkun\/bookkit\/blob\/main\/example\/scripts\/spread\.py">View on GitHub<\/a>/);
  assert.match(src, /Linked from <a href="\.\.\/\.\.\/01-measure\.html">1\. A mean and its spread<\/a>, <a href="\.\.\/\.\.\/02-compare\.html">2\. Comparing two samples<\/a>/);
  // Highlighted, one element per line, each with an id a link can point at.
  assert.match(src, /<span class="source-line" id="L20"><a class="source-n" href="#L20">20<\/a><span class="hljs-keyword">def<\/span> <span class="hljs-title function_">interval<\/span>/);
  // A docstring spans lines; every line of it closes the span it opens.
  for (const line of src.split('<span class="source-line"').slice(1)) {
    const body = line.slice(0, line.lastIndexOf("</span>"));
    assert.equal((body.match(/<span/g) ?? []).length, (body.match(/<\/span>/g) ?? []).length, `unbalanced spans in: ${line.slice(0, 80)}`);
  }
  // Links with a scheme and the stylesheet's own are untouched.
  assert.match(first, /href="https:\/\/github\.com\/changkun\/bookkit">Source on GitHub/);
});

test("a link to a directory or to a file that is not there fails the strict build", () => {
  const book = copyBook(EXAMPLE, "example-broken");
  mkdirSync(join(book, "runs/read"), { recursive: true });
  writeFileSync(join(book, "runs/read/out.txt"), "1\n");
  const note = join(book, "docs/02-compare.md");
  writeFileSync(note, read(note) + "\nResults: [`runs/read/`](../runs/read/), [gone](../scripts/gone.py), ![no plot](figures/none.svg), [far](../../../outside.txt).\n");
  const strict = build(book);
  assert.equal(strict.status, 1);
  assert.match(strict.log, /docs\/02-compare\.md: link to \.\.\/runs\/read\/: it is a directory/);
  assert.match(strict.log, /docs\/02-compare\.md: link to \.\.\/scripts\/gone\.py: no such file/);
  assert.match(strict.log, /docs\/02-compare\.md: link to figures\/none\.svg: no such image/);
  assert.match(strict.log, /docs\/02-compare\.md: link to \.\.\/\.\.\/\.\.\/outside\.txt: it leaves the repository/);
  assert.match(strict.log, /4 error\(s\)/);
  // Lenient: the site is written, and the links stay as the note wrote them.
  const lenient = build(book, "--lenient");
  assert.equal(lenient.status, 0, lenient.log);
  assert.match(lenient.read("02-compare.html"), /<a href="\.\.\/runs\/read\/">/);
  // A file in the directory can be linked; it gets a page.
  writeFileSync(note, read(note).replace("](../runs/read/), [gone](../scripts/gone.py), ![no plot](figures/none.svg), [far](../../../outside.txt)", "](../runs/read/out.txt)"));
  const fixed = build(book);
  assert.equal(fixed.status, 0, fixed.log);
  assert.ok(existsSync(join(fixed.out, "src/runs/read/out.txt.html")));
});

test("without `sources`, a book's links are written as the author wrote them", () => {
  const book = copyBook(EXAMPLE, "example-nosources");
  const cfg = join(book, "book.config.ts");
  writeFileSync(cfg, read(cfg).replace(/  sources: \{[^\n]*\n/, ""));
  const b = build(book);
  assert.equal(b.status, 0, b.log);
  assert.match(b.read("01-measure.html"), /<a href="\.\.\/scripts\/spread\.py">/);
  assert.match(b.read("01-measure.html"), /<a href="02-compare\.md">/);
  assert.ok(!existsSync(join(b.out, "src")));
});

test("a landing page among the notes is the site's root and lists the others", () => {
  const book = copyBook(EXAMPLE, "example-index");
  writeFileSync(join(book, "docs/index.md"), "# Example notes\n\nTwo notes on one sample.\n");
  const cfg = join(book, "book.config.ts");
  writeFileSync(cfg, read(cfg).replace(`pages: ["01-measure.md"`, `pages: ["index.md", "01-measure.md"`));
  const b = build(book);
  assert.equal(b.status, 0, b.log);
  const home = b.read("index.html");
  assert.doesNotMatch(home, /http-equiv="refresh"/);
  assert.match(home, /<nav class="book-toc"[^>]*><section class="bt-part"><ol><li><a href="\.\/01-measure\.html">/);
});

test("the page list is read in order, and what is missing is named", () => {
  const book = loadPlainBook({ content: "example/docs/", pages: ["02-compare.md", "01-measure.md"], title: "T" });
  assert.deepEqual(book.pages.map((p) => [p.file, p.href, p.kind, p.num]), [["example/docs/02-compare.md", "02-compare.html", "front", ""], ["example/docs/01-measure.md", "01-measure.html", "front", ""]]);
  assert.deepEqual(book.plain, { content: "example/docs" });
  assert.throws(() => loadPlainBook({ content: "example/docs", pages: ["03-nope.md"] }), /lists example\/docs\/03-nope\.md, which does not exist/);
  assert.throws(() => resolveConfig({ content: "docs" }), /pages must list/);
  assert.throws(() => resolveConfig({ pages: ["a.md"] }), /pages needs content/);
  // A book of plain notes has no briefs to ask for, unless it says otherwise.
  assert.equal(resolveConfig({ content: "docs", pages: ["a.md"] }).checks.brief, false);
  assert.equal(resolveConfig({ content: "docs", pages: ["a.md"], checks: { brief: true } }).checks.brief, true);
  assert.equal(resolveConfig({}).checks.brief, true);
});

test("a source file's language follows its name", () => {
  assert.equal(sourceLanguage("scripts/patch.py"), "python");
  assert.equal(sourceLanguage("pyproject.toml"), "ini");
  assert.equal(sourceLanguage("Makefile"), "makefile");
  assert.equal(sourceLanguage("notes/data.bin"), undefined);
});
