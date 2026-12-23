// The page at the root of a book with two editions (pipeline/root.ts): where it sends a
// reader, and when a build writes it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { OPEN_EDITION, rootPage } from "../pipeline/root.ts";
import { FIXTURES, build, copyBook } from "./helpers.ts";

// Where a reader with these languages, this last choice, and this browser is sent.
function opens(languages: string[], chosen: string | null = null, userAgent = "Chrome") {
  let to = "";
  runInNewContext(OPEN_EDITION, {
    navigator: { languages, language: languages[0], userAgent },
    localStorage: { getItem: (k: string) => (k === "lang" ? chosen : null) },
    location: { replace: (href: string) => { to = href; } },
  });
  return to;
}

test("the root opens the first of the reader's languages that has an edition", () => {
  assert.equal(opens(["en-US", "de-SE", "zh-Hans-SE", "sv-SE"]), "en/index.html");
  assert.equal(opens(["zh-CN", "en"]), "zh/index.html");
  assert.equal(opens(["de", "zh-CN", "en"]), "zh/index.html");
  assert.equal(opens(["de", "sv"]), "en/index.html");
  assert.equal(opens([]), "en/index.html");
});

test("the last choice comes before the browser's languages, and WeChat reads Chinese", () => {
  assert.equal(opens(["en-US"], "zh"), "zh/index.html");
  assert.equal(opens(["zh-CN"], "en"), "en/index.html");
  assert.equal(opens(["en-US"], "fr"), "en/index.html");
  assert.equal(opens(["en-US"], null, "MicroMessenger/8.0"), "zh/index.html");
});

test("without scripts the root opens the first edition, and the checks still pass over it", () => {
  const zh = { lang: "zh" as const, title: "书" }, en = { lang: "en" as const, title: "Books & Notes" };
  const page = rootPage([zh, en]);
  assert.match(page, /<title>书 · Books &amp; Notes<\/title><noscript><meta http-equiv="refresh" content="0; url=zh\/index\.html"><\/noscript>/);
  assert.match(rootPage([en, zh]), /url=en\/index\.html/);
  assert.match(page.slice(0, 400), /<meta http-equiv="refresh"/); // tools/shots.ts
});

test("a book with two editions gets the page, one with a single edition a plain forward", () => {
  const book = copyBook(join(FIXTURES, "classic"), "root-two");
  cpSync(join(book, "en"), join(book, "zh"), { recursive: true });
  const yml = join(book, "zh/book.yml");
  writeFileSync(yml, readFileSync(yml, "utf8").replace(/^title: .*$/m, "title: 测试书"));
  const both = build(book, "--lenient");
  assert.equal(both.status, 0, both.log);
  assert.match(both.read("index.html"), /<title>[^<]+ · 测试书<\/title>/);
  assert.ok(both.read("index.html").includes(OPEN_EDITION));
  assert.doesNotMatch(build(copyBook(join(FIXTURES, "classic"), "root-one")).read("index.html"), /<script>/);
});
