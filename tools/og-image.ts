// Render the link-preview image (og:image): the book cover on the left, title, subtitle, author,
// and address on the right, 1200 × 630 PNG. Chat apps and social sites do not render SVG
// previews, so this is a raster image, committed to the repo and copied by the build. Rerun after
// changing the cover, the title, or the address in <lang>/book.yml:
//
//   CHROME=<chrome-headless-shell> bookkit og-image [lang]     writes <assets>/og-<lang>.png
//
// The edition is the one named, or the book's first; the cover is the module
// the config names as `cover`, and the image goes to the config's `assets`
// directory (src/styles), where the build picks it up.
//
// The colors are Latere's ink palette in its dark theme, so the light cover stands out in a feed.
//
// A title set for one edition can be too long for the cover at these sizes and run into the
// art. The config's `ogCss.<lang>` is CSS added to that edition's card: the cover's text has
// the class names of the landing page (.bc-author, .bc-title, .bc-sub) and the cover is a size
// container, so `.bc-title { font-size: 8.6cqw }` is the size the same rule gives on the page.

import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";
import { loadConfig } from "../config.ts";
import type { Lang } from "../pipeline/i18n.ts";

const chrome = process.env.CHROME;
if (!chrome) throw new Error("set CHROME to the chrome-headless-shell binary (see CONVENTIONS.md, Commands)");

const config = await loadConfig();
const lang = process.argv[2] ?? config.editions[0];
if (!config.cover) throw new Error("book.config.ts names no cover module (cover: \"src/cover.ts\")");
const { coverArt } = await import(pathToFileURL(resolve(config.cover)).href) as { coverArt: () => string };

const art = `data:image/svg+xml;base64,${Buffer.from(coverArt()).toString("base64")}`;
// A book of plain notes keeps these in its config, a translation of it may give its
// own (translations.<lang>); an edition keeps them in its book.yml.
const t = config.content !== undefined ? config.translations?.[lang as Lang] : undefined;
const y = (config.content !== undefined ? { ...config, title: t?.title ?? config.title, subtitle: t?.subtitle ?? config.subtitle, author: t?.author ?? config.author } : parseYaml(readFileSync(`${lang}/book.yml`, "utf8"))) as { title: string; subtitle: string; author: string; url: string };
const address = y.url.replace(/^https?:\/\//, "").replace(/\/$/, "");

const card = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=block">
<style>
  html, body { margin: 0; }
  body { width: 1200px; height: 630px; background: #161616; color: #ececec; display: flex; align-items: center; overflow: hidden; }
  .cover { container-type: inline-size; position: relative; width: 340px; height: 510px; margin-left: 84px; flex: none; border-radius: 4px; overflow: hidden; color: #0d0d0d; box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.08); }
  .cover img { position: absolute; inset: 0; width: 100%; height: 100%; }
  :where(.cover) .t { position: absolute; top: 7.5%; left: 9%; right: 8%; }
  :where(.cover) .a { font: 500 15px/1 Inter, sans-serif; color: #525252; margin-bottom: 29px; }
  :where(.cover) .h { font: 600 37px/1.05 Inter, sans-serif; letter-spacing: -0.025em; }
  :where(.cover) .s { font: 400 15.5px/1.35 Inter, sans-serif; color: #525252; margin-top: 17px; max-width: 22ch; }
  .text { margin-left: 72px; margin-right: 72px; }
  .title { font: 600 66px/1.08 Inter, sans-serif; letter-spacing: -0.025em; }
  .sub { font: 400 32px/1.3 Inter, sans-serif; color: #b4b4b4; margin-top: 22px; text-wrap: balance; }
  .by { font: 500 24px/1 Inter, sans-serif; color: #b4b4b4; margin-top: 46px; }
  .url { font: 400 22px/1 Inter, sans-serif; color: #9a9a9a; margin-top: 18px; }
</style>${config.ogCss?.[lang as Lang] ? `<style>${config.ogCss[lang as Lang]}</style>` : ""}</head><body>
<div class="cover"><img src="${art}" alt=""><div class="t"><div class="a bc-author">${y.author}</div><div class="h bc-title">${y.title}</div><div class="s bc-sub">${y.subtitle}</div></div></div>
<div class="text"><div class="title">${y.title}</div><div class="sub">${y.subtitle}</div><div class="by">${y.author}</div><div class="url">${address}</div></div>
</body></html>`;

const browser = await chromium.launch({ executablePath: chrome });
const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 } })).newPage();
await page.setContent(card, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
const path = `${config.assets}/og-${lang}.png`;
await page.screenshot({ path, type: "png" });
console.log(`wrote ${path}`);
await browser.close();
