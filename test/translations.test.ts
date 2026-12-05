// A translation of a book of plain notes (config key `translations`): the
// notes stay at the site's root, the translation is written under zh/ from
// the same page list, a page it does not have yet is the original's and is
// marked, the two editions link each other page by page, and a translated
// page's links resolve from its own file.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIT, build, copyBook } from "./helpers.ts";
import { loadPlainBook, plainPageFiles } from "../pipeline/book.ts";
import { resolveConfig } from "../config.ts";

const EXAMPLE = join(KIT, "example");
const read = (file: string) => readFileSync(file, "utf8");

// The example book with a Chinese translation of its first note. The second is
// not translated. `home` gives the notes a landing page, and the translation
// its own when `zhHome` is set; `config` adds keys to the translation.
function translated(name: string, o: { home?: boolean; zhHome?: boolean; config?: string; zh?: string } = {}): string {
  const book = copyBook(EXAMPLE, name);
  const cfg = join(book, "book.config.ts");
  const zh = `{ content: "docs/zh", title: "示例笔记", subtitle: "两篇笔记"${o.zhHome ? `, home: "site/index.zh.md"` : ""}${o.zh ?? ""} }`;
  writeFileSync(cfg, read(cfg)
    .replace(`  content: "docs",`, `  url: "https://example.org/notes/",\n  content: "docs",${o.home ? `\n  home: "site/index.md",` : ""}`)
    .replace(/(  pages: \[[^\]]*\],\n)/, `$1  translations: { zh: ${zh} },\n${o.config ?? ""}`));
  mkdirSync(join(book, "docs/zh"), { recursive: true });
  writeFileSync(join(book, "docs/figures/dot.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64"));
  writeFileSync(join(book, "docs/zh/01-measure.md"), [
    "# 1. 均值与离散",
    "",
    "代码：[`scripts/spread.py`](../../scripts/spread.py)，区间在 [`interval`](../../scripts/spread.py#L20) 中计算。",
    "",
    "五次运行分别用了 4.1、3.9、4.4、4.0 和 4.2 秒。",
    "",
    "![五次运行](../figures/runs.svg)",
    "",
    "一个点：![点](../figures/dot.png)。下一篇是[第二篇笔记](02-compare.md)，英文原文见[这里](../01-measure.md)。",
    "",
  ].join("\n"));
  if (o.home) {
    mkdirSync(join(book, "site"), { recursive: true });
    writeFileSync(join(book, "site/index.md"), `# Example notes\n\nStart with [the first note](../docs/01-measure.md).${o.zhHome ? " [中文](index.zh.md)" : ""}\n`);
    if (o.zhHome) writeFileSync(join(book, "site/index.zh.md"), "# 示例笔记\n\n从[第一篇](../docs/zh/01-measure.md)开始。[English](index.md)\n");
  }
  return book;
}

test("the key belongs to a book of plain notes, and each translation has a language and a directory of its own", () => {
  const plain = { content: "docs", pages: ["a.md"] };
  assert.throws(() => resolveConfig({ translations: { zh: { content: "docs/zh" } } }), /translations needs content/);
  assert.throws(() => resolveConfig({ ...plain, translations: { en: { content: "docs/en" } } }), /translations\.en: the notes are in en already/);
  assert.throws(() => resolveConfig({ ...plain, lang: "zh", translations: { zh: { content: "docs/en" } } }), /translations\.zh: the notes are in zh already/);
  assert.throws(() => resolveConfig({ ...plain, translations: { zh: {} as never } }), /translations\.zh\.content must name the directory/);
  assert.throws(() => resolveConfig({ ...plain, translations: { zh: { content: "docs/" } } }), /translations\.zh\.content is the notes' own directory/);
  assert.throws(() => resolveConfig({ ...plain, translations: { zh: { content: "docs/zh", home: "README.zh.md" } } }), /translations\.zh\.home translates the landing page, and the book has none/);
  assert.throws(() => resolveConfig({ ...plain, original: "zh", translations: { zh: { content: "docs/zh" } } }), /original is zh, and the notes are in en/);
  assert.throws(() => resolveConfig({ ...plain, translations: { fr: { content: "docs/fr" } } as never }), /translations\.fr: the engine has words for en and zh only/);
  // The notes are the first edition and what a translation falls back to.
  const c = resolveConfig({ ...plain, lang: "zh", translations: { en: { content: "docs/en" } } });
  assert.deepEqual(c.editions, ["zh", "en"]);
  assert.equal(c.original, "zh");
  // Without the key: one edition, as before.
  assert.deepEqual(resolveConfig({ ...plain, lang: "zh" }).editions, ["zh"]);
  assert.equal(resolveConfig({ ...plain, lang: "zh" }).original, "en");
});

test("a translation's pages are under its language, read from its directory, or from the original's while not translated", () => {
  const book = translated("tr-pages", { home: true });
  const at = (p: string) => join(book, p);
  const zh = loadPlainBook({ content: at("docs/zh"), pages: ["01-measure.md", "02-compare.md"], home: at("site/index.zh.md"), lang: "zh", from: { content: at("docs"), home: at("site/index.md") } });
  assert.deepEqual(zh.pages.map((p) => [p.file.slice(book.length + 1), p.href, p.kind, !!p.untranslated]), [
    ["site/index.md", "zh/index.html", "index", true],
    ["docs/zh/01-measure.md", "zh/01-measure.html", "front", false],
    ["docs/02-compare.md", "zh/02-compare.html", "front", true],
  ]);
  assert.deepEqual(zh.plain, { content: at("docs/zh"), home: true, base: "zh/" });
  // Every edition's pages by their files, a translation's whether there yet or not.
  const files = plainPageFiles({ content: "docs", pages: ["01-measure.md", "02-compare.md"], home: "site/index.md", translations: { zh: { content: "docs/zh", home: "site/index.zh.md" } } });
  assert.deepEqual([...files.get("en")!], [["site/index.md", "index.html"], ["docs/01-measure.md", "01-measure.html"], ["docs/02-compare.md", "02-compare.html"]]);
  assert.deepEqual([...files.get("zh")!], [["site/index.zh.md", "zh/index.html"], ["docs/zh/01-measure.md", "zh/01-measure.html"], ["docs/zh/02-compare.md", "zh/02-compare.html"]]);
});

test("a page not translated yet is the original's, marked; a strict build refuses it unless the check is off", () => {
  const book = translated("tr-fallback");
  const strict = build(book);
  assert.equal(strict.status, 1);
  assert.match(strict.log, /docs\/zh\/02-compare\.md: not translated yet \(built from docs\/02-compare\.md\)/);
  assert.match(strict.log, /1 error\(s\)/);
  const b = build(book, "--lenient");
  assert.equal(b.status, 0, b.log);
  assert.match(b.log, /built en: 2 pages, 0 cited works, 1 source files/);
  assert.match(b.log, /built zh: 2 pages \(1 not translated yet\), 0 cited works, 1 source files/);
  const page = b.read("zh/02-compare.html");
  assert.match(page, /<html lang="zh" data-page-kind="front">/);
  assert.match(page, /<p class="status-line status-untranslated" role="note">本页尚未译成中文，以下为英文原文。<\/p>/);
  assert.match(page, /<h1 id="top">2\. Comparing two samples<\/h1>/);
  assert.doesNotMatch(b.read("zh/01-measure.html"), /status-untranslated/);
  // The check off: the strict build passes and still marks the page.
  const off = build(translated("tr-fallback-off", { config: "  checks: { translated: false },\n" }));
  assert.equal(off.status, 0, off.log);
  assert.match(off.read("zh/02-compare.html"), /status-untranslated/);
});

test("both editions: the language button on every page, the alternates where both pages are translated, the edition's own words", () => {
  const b = build(translated("tr-alt"), "--lenient");
  assert.equal(b.status, 0, b.log);
  const en1 = b.read("01-measure.html"), zh1 = b.read("zh/01-measure.html"), en2 = b.read("02-compare.html"), zh2 = b.read("zh/02-compare.html");
  // A translated page and its original point at each other.
  assert.match(en1, /<link rel="alternate" hreflang="zh" href="https:\/\/example\.org\/notes\/zh\/01-measure\.html">/);
  assert.match(en1, /<a class="lang-btn" href="\.\/zh\/01-measure\.html" hreflang="zh" title="Read this page in Chinese">中文<\/a>/);
  assert.match(zh1, /<link rel="alternate" hreflang="en" href="https:\/\/example\.org\/notes\/01-measure\.html">/);
  assert.match(zh1, /<a class="lang-btn" href="\.\.\/01-measure\.html" hreflang="en" title="Read this page in English">EN<\/a>/);
  // A page not translated yet: the button, and no alternate on either side.
  assert.match(en2, /<a class="lang-btn" href="\.\/zh\/02-compare\.html"/);
  assert.match(zh2, /<a class="lang-btn" href="\.\.\/02-compare\.html"/);
  assert.doesNotMatch(en2 + zh2, /rel="alternate"/);
  // The translation's language, title, words, and addresses; the chrome leads inside it.
  assert.match(zh1, /<html lang="zh" data-page-kind="front"[^>]*>/);
  assert.match(zh1, /<title>1\. 均值与离散 · 示例笔记<\/title>/);
  assert.match(zh1, /<meta property="og:url" content="https:\/\/example\.org\/notes\/zh\/01-measure\.html">/);
  assert.match(zh1, /<meta property="og:locale" content="zh_CN">/);
  assert.match(zh1, /<a class="brand" href="\.\.\/zh\/01-measure\.html">示例笔记<\/a>/);
  assert.match(zh1, /<a class="pager-next" href="\.\.\/zh\/02-compare\.html">/);
  assert.match(zh1, /<nav id="sidebar" class="sidebar" aria-label="全书目录"><ol class="nav-list nav-front"><li><a href="\.\.\/zh\/01-measure\.html" aria-current="page">/);
  assert.match(zh1, /<footer class="site-footer"><div>示例笔记：两篇笔记 · © 2026 bookkit/);
  assert.match(zh1, /<link rel="stylesheet" href="\.\.\/assets\/book\.css\?v=\w+">/);
  // The header holds a fourth button; the engine's stylesheet gets the rules that fit it on a narrow phone.
  assert.ok(b.read("assets/book.css").startsWith(read(join(KIT, "styles/book.css")) + read(join(KIT, "styles/translation.css"))));
  // The search of each edition holds its own pages only.
  const search = (lang: string) => (JSON.parse(b.read(`assets/search-${lang}.json`)) as Array<{ h: string }>).map((r) => r.h);
  assert.ok(search("zh").length && search("zh").every((h) => h.startsWith("zh/")), search("zh").join(" "));
  assert.ok(search("en").length && search("en").every((h) => !h.startsWith("zh/")), search("en").join(" "));
  // A page showing a source file belongs to the edition that links to it, and has no button.
  const src = b.read("zh/src/scripts/spread.py.html");
  assert.match(src, /<html lang="zh" data-page-kind="source" data-no-toc>/);
  assert.match(src, /引用于 <a href="\.\.\/\.\.\/\.\.\/zh\/01-measure\.html">1\. 均值与离散<\/a>, <a href="\.\.\/\.\.\/\.\.\/zh\/02-compare\.html">2\. Comparing two samples<\/a>/);
  assert.doesNotMatch(src + b.read("src/scripts/spread.py.html"), /lang-btn|rel="alternate"/);
  // Without a landing page of its own, the translation's directory forwards to its first page.
  assert.match(b.read("zh/index.html"), /<meta http-equiv="refresh" content="0; url=01-measure\.html">/);
  assert.match(b.read("index.html"), /url=01-measure\.html/);
});

test("a translated page's links and images resolve from its own file; a page still the original's links inside the translation", () => {
  const b = build(translated("tr-links"), "--lenient");
  assert.equal(b.status, 0, b.log);
  const zh1 = b.read("zh/01-measure.html"), zh2 = b.read("zh/02-compare.html");
  // One more ../ reaches the repository's root: the script, with its fragment.
  assert.match(zh1, /<a href="\.\.\/zh\/src\/scripts\/spread\.py\.html"><code>scripts\/spread\.py<\/code><\/a>/);
  assert.match(zh1, /<a href="\.\.\/zh\/src\/scripts\/spread\.py\.html#L20"><code>interval<\/code><\/a>/);
  // An image beside the original's pages is the original's copy, not a second one.
  assert.match(zh1, /<img src="\.\.\/figures\/runs\.svg" alt="五次运行">/);
  assert.match(zh1, /<img src="\.\.\/figures\/dot\.png" alt="点">/);
  assert.ok(existsSync(join(b.out, "figures/dot.png")));
  assert.ok(!existsSync(join(b.out, "zh/figures")) && !existsSync(join(b.out, "zh/files")));
  // A note of the translation is its page there, translated or not; the original's file is the original's page.
  assert.match(zh1, /<a href="\.\.\/zh\/02-compare\.html">第二篇笔记<\/a>/);
  assert.match(zh1, /<a href="\.\.\/01-measure\.html">这里<\/a>/);
  // The fallback page was written beside the original's notes, and its links stay in the translation.
  assert.match(zh2, /<a href="\.\.\/zh\/01-measure\.html">The first note<\/a>/);
  assert.match(zh2, /<a href="\.\.\/zh\/src\/scripts\/spread\.py\.html/);
  // The original's pages are unchanged by the translation's links.
  assert.match(b.read("01-measure.html"), /<a href="\.\/src\/scripts\/spread\.py\.html"><code>scripts\/spread\.py<\/code><\/a>/);
  // A link written as from the original's directory misses the script; the build says where.
  const book = translated("tr-links-wrong");
  writeFileSync(join(book, "docs/zh/01-measure.md"), read(join(book, "docs/zh/01-measure.md")) + "\n[脚本](../scripts/spread.py)\n");
  const wrong = build(book, "--lenient");
  assert.match(wrong.log, /docs\/zh\/01-measure\.md: link to \.\.\/scripts\/spread\.py: no such file/);
});

test("landing pages: each edition's lists its own pages; one not translated yet is the original's", () => {
  const b = build(translated("tr-home", { home: true, zhHome: true, zh: `, series: { name: "系列", items: [{ label: "1", title: "示例笔记", current: true }] }` }), "--lenient");
  assert.equal(b.status, 0, b.log);
  const home = b.read("zh/index.html");
  assert.match(home, /<title>示例笔记<\/title>/);
  assert.match(home, /<nav class="book-toc" aria-label="目录"><section class="bt-part"><ol><li><a href="\.\.\/zh\/01-measure\.html">/);
  assert.match(home, /从<a href="\.\.\/zh\/01-measure\.html">第一篇<\/a>开始。<a href="\.\.\/index\.html">English<\/a>/);
  assert.match(home, /<a class="lang-btn" href="\.\.\/index\.html" hreflang="en"/);
  assert.match(home, /<link rel="alternate" hreflang="en" href="https:\/\/example\.org\/notes\/index\.html">/);
  // The translation names the series in its words; the notes keep none.
  assert.match(home, /<h2 id="series" class="unnumbered">系列<\/h2>/);
  assert.match(b.read("zh/01-measure.html"), /<nav class="series series-strip" aria-label="系列：系列">/);
  assert.doesNotMatch(b.read("index.html") + b.read("01-measure.html"), /class="series/);
  // The notes link a file of the translation: its page there.
  assert.match(b.read("index.html"), /<a href="\.\/01-measure\.html">the first note<\/a>\. <a href="\.\/zh\/index\.html">中文<\/a>/);
  // Without its own file the landing page is the original's, marked, and its links stay in the translation.
  const fall = build(translated("tr-home-fallback", { home: true }), "--lenient");
  assert.match(fall.log, /zh\/index\.html: not translated yet \(built from site\/index\.md\)/);
  const page = fall.read("zh/index.html");
  assert.match(page, /status-untranslated/);
  assert.match(page, /<a href="\.\.\/zh\/01-measure\.html">the first note<\/a>/);
  assert.doesNotMatch(page, /rel="alternate"/);
});

test("with the key, the original edition built alone is the book built without it", () => {
  const files = (dir: string, at = ""): string[] => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((f) => f.isDirectory() ? files(dir, `${at}${f.name}/`) : [`${at}${f.name}`]);
  const book = translated("tr-same");
  // A twin of the book, the same in every file but for the key.
  const twin = copyBook(book, "tr-same-without");
  writeFileSync(join(twin, "book.config.ts"), read(join(twin, "book.config.ts")).replace(/  translations: [^\n]*\n/, ""));
  assert.doesNotMatch(read(join(twin, "book.config.ts")), /translations/);
  const without = build(twin);
  const only = build(book, "--only", "en");
  assert.equal(without.status, 0, without.log);
  assert.equal(only.status, 0, only.log);
  const stamp = (s: string) => s.replace(/\?v=\w+/g, "?v=");
  assert.deepEqual(files(only.out).sort(), files(without.out).sort());
  for (const f of files(without.out)) assert.equal(stamp(read(join(only.out, f))), stamp(read(join(without.out, f))), f);
});
