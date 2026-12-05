// Check that nothing overlaps or runs off the page at any window width. Run
// from the book's root, on a built site:
//
//   bookkit sweep [page.html ...] [--site <dir>] [--base /sub/path/]
//                 [--from 320] [--to 2560] [--step 20] [--scheme light|dark]
//
// Without pages it takes the landing page (index.html), or the first page
// there is, and the landing page of each translation of plain notes. Each
// page is loaded once in headless Chromium and its window is then set to
// every width from --from to --to; at each width the page is asked, by its
// own geometry:
//
//   - whether the document scrolls sideways (it must not; a wide table or a
//     long code line scrolls inside its own box);
//   - whether two boxes of the header overlap (the menu button, the name,
//     the links and buttons), or one leaves the window, or the site's name
//     is cut short or needs more than the two lines the header has for it;
//   - whether buttons that sit in a row keep a gap (the header's tools, the
//     pager, the bar of a large view);
//   - whether two items of the footer or of the series strip overlap;
//   - whether a table's box or a code block is wider than the window.
//
// On pages with a figure that opens large, the large view is opened at a few
// widths, checked the same way, and closed with Escape; focus must be back on
// the figure.
//
// --scheme dark sweeps the dark theme: the system's scheme is dark and the
// reader's stored choice is dark, so a site that opens light by default is
// dark too.
//
// Uses the Chromium that Playwright has cached; set CHROME=/path to override.
// Exit status 1 when anything was found.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { chromePath, serve } from "./site.ts";
import { loadConfig } from "../config.ts";

const argv = process.argv.slice(2);
const VALUED = ["--site", "--base", "--from", "--to", "--step", "--scheme"];
const value = (f: string, d: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const SITE = value("--site", "_site");
const BASE = value("--base", "/");
const FROM = Number(value("--from", "320")), TO = Number(value("--to", "2560")), STEP = Number(value("--step", "20"));
const SCHEME = value("--scheme", "light") as "light" | "dark";
let pages = argv.filter((a, i) => !a.startsWith("--") && !VALUED.includes(argv[i - 1]));
if (!pages.length) {
  pages = [existsSync(join(SITE, "index.html")) ? "index.html" : readdirSync(SITE).filter((f) => f.endsWith(".html")).sort()[0]];
  // A book of plain notes with translations: the landing page of each translation too.
  for (const lang of Object.keys((await loadConfig()).translations ?? {})) if (existsSync(join(SITE, lang, "index.html"))) pages.push(`${lang}/index.html`);
}

// Runs in the page: what is wrong at the width the window has now.
function inspect(): string[] {
  const W = window.innerWidth;
  const out: string[] = [];
  const name = (e: Element) => `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className ? `.${e.className.trim().split(/\s+/)[0]}` : ""}`;
  const shown = (e: Element) => {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    return r.width > 0.5 && r.height > 0.5 && cs.visibility !== "hidden" && cs.display !== "none";
  };
  const hit = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  // Of a set of candidates, those that hold no other candidate: the boxes a reader sees side by side.
  const leaves = (sel: string) => { const all = [...document.querySelectorAll(sel)].filter(shown); return all.filter((e) => !all.some((o) => o !== e && e.contains(o))); };
  // A link that wraps has one box per line; two wrapped neighbors overlap only if two of those do.
  const lines = (e: Element) => [...e.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
  const noOverlap = (what: string, els: Element[]) => {
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      if (lines(els[i]).some((a) => lines(els[j]).some((b) => hit(a, b)))) out.push(`${what}: ${name(els[i])} "${(els[i].textContent ?? "").trim().slice(0, 20)}" overlaps ${name(els[j])} "${(els[j].textContent ?? "").trim().slice(0, 20)}"`);
    }
  };

  // The document does not scroll sideways.
  const over = document.documentElement.scrollWidth - W;
  if (over > 1) {
    const culprits: string[] = [];
    for (const e of document.querySelectorAll("body *")) {
      if (e.closest(".table-wrap, pre, .math-body, .zoom-stage, .sidebar")) continue;
      if (e.getBoundingClientRect().right > W + 1 && shown(e)) culprits.push(name(e));
    }
    out.push(`the page scrolls sideways by ${Math.round(over)}px (${[...new Set(culprits)].slice(0, 4).join(", ")})`);
  }

  // The header: its boxes do not overlap and stay in the window.
  const header = leaves(".topbar button, .topbar a, .topbar .brand-name, .topbar .crumbs a");
  noOverlap("header", header);
  for (const e of header) { const r = e.getBoundingClientRect(); if (r.left < -0.5 || r.right > W + 0.5) out.push(`header: ${name(e)} leaves the window`); }

  // The site's name is whole: a name cut to an ellipsis overlaps nothing, and still is not there.
  for (const e of document.querySelectorAll<HTMLElement>(".topbar .brand-name, .topbar .brand:not(:has(.brand-name))")) {
    if (shown(e) && e.scrollWidth > e.clientWidth + 1) out.push(`header: the site's name is cut short (${e.clientWidth} of ${e.scrollWidth}px)`);
    else if (shown(e) && e.scrollHeight > e.clientHeight + 1) out.push(`header: the site's name needs more than two lines (${e.clientHeight} of ${e.scrollHeight}px high)`);
    else if (!shown(e)) out.push("header: the site's name is not shown");
  }

  // Buttons in a row keep a gap.
  for (const row of document.querySelectorAll(".topbar, .topbar-tools, .pager, .zoom-bar, .fig-large-bar")) {
    const items = [...row.children].filter((c) => shown(c) && ((c.textContent ?? "").trim() || c.querySelector("svg, span"))).map((c) => ({ c, r: c.getBoundingClientRect() })).sort((a, b) => a.r.left - b.r.left);
    for (let i = 1; i < items.length; i++) {
      const a = items[i - 1], b = items[i];
      const sameRow = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 0.5 * Math.min(a.r.height, b.r.height);
      if (sameRow && b.r.left - a.r.right < 2) out.push(`${name(row)}: no gap between ${name(a.c)} and ${name(b.c)} (${(b.r.left - a.r.right).toFixed(1)}px)`);
    }
  }

  // The footer and the series strip: their items do not overlap.
  noOverlap("footer", leaves(".site-footer a, .site-footer .foot-author, .site-footer .foot-org, .site-footer .page-stat"));
  noOverlap("series", leaves(".series-strip .series-name, .series-strip .series-item"));
  noOverlap("pager", leaves(".pager a"));

  // A table's box and a code block fit the window; what is wider scrolls inside them.
  for (const e of document.querySelectorAll(".article .table-wrap, .article pre, .article .note-fig, .article .figure")) {
    const r = e.getBoundingClientRect();
    if (shown(e) && (r.right > W + 1 || r.left < -1)) out.push(`${name(e)} is wider than the window (${Math.round(r.left)} to ${Math.round(r.right)} of ${W})`);
  }
  return [...new Set(out)];
}

const frames = (tab: Page) => tab.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

// Widths as ranges: 320-380, 420.
function ranges(ws: number[]): string {
  const out: string[] = [];
  let a = ws[0], b = ws[0];
  for (const w of ws.slice(1)) { if (w === b + STEP) b = w; else { out.push(a === b ? `${a}` : `${a}-${b}`); a = b = w; } }
  out.push(a === b ? `${a}` : `${a}-${b}`);
  return out.join(", ");
}

async function main() {
  const server = await serve(SITE, BASE);
  const browser = await chromium.launch({ executablePath: chromePath() });
  let total = 0;
  for (const page of pages) {
    const ctx = await browser.newContext({ viewport: { width: FROM, height: 900 }, colorScheme: SCHEME, deviceScaleFactor: 1 });
    // The reader's choice of theme, as the page stores it.
    await ctx.addInitScript((scheme) => { try { localStorage.setItem("theme", scheme); } catch { /* no storage */ } }, SCHEME);
    const tab = await ctx.newPage();
    const errors: string[] = [];
    tab.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
    const res = await tab.goto(server.url + page, { waitUntil: "networkidle" });
    if (!res || !res.ok()) { console.log(`✗ ${page}: not found under ${BASE}`); total++; await ctx.close(); continue; }
    await tab.evaluate(() => document.fonts.ready.then(() => undefined));
    const found = new Map<string, number[]>();
    const note = (p: string, w: number) => found.set(p, [...(found.get(p) ?? []), w]);
    let widths = 0;
    for (let w = FROM; w <= TO; w += STEP) {
      await tab.setViewportSize({ width: w, height: 900 });
      await frames(tab);
      for (const p of await tab.evaluate(inspect)) note(p, w);
      widths++;
    }
    // The large view of a figure, at a phone's width, a tablet's, and a desk's.
    const hasZoom = (await tab.locator(".note-fig-open").count()) > 0;
    for (const w of hasZoom ? [...new Set([FROM, 390, 768, 1280])].filter((x) => x >= FROM && x <= TO) : []) {
      await tab.setViewportSize({ width: w, height: 844 });
      const opener = tab.locator(".note-fig-open").first();
      await opener.scrollIntoViewIfNeeded();
      await opener.click();
      if (!(await tab.locator(".zoom").count())) { note("large view: a click on the figure does not open it", w); continue; }
      await frames(tab);
      for (const p of await tab.evaluate(inspect)) note(`large view: ${p}`, w);
      const fit = await tab.evaluate(() => {
        const s = document.querySelector(".zoom-stage")!.getBoundingClientRect(), c = document.querySelector(".zoom-content")!.getBoundingClientRect();
        return { inside: c.left >= s.left - 0.5 && c.right <= s.right + 0.5 && c.top >= s.top - 0.5 && c.bottom <= s.bottom + 0.5, drawn: c.width > 40 && c.height > 20 };
      });
      if (!fit.inside || !fit.drawn) note("large view: the picture does not open fitted inside the stage", w);
      await tab.keyboard.press("Escape");
      const closed = await tab.evaluate(() => ({ gone: !document.querySelector(".zoom"), focus: !!document.activeElement?.classList.contains("note-fig-open") }));
      if (!closed.gone) note("large view: Escape does not close it", w);
      else if (!closed.focus) note("large view: focus does not return to the figure", w);
    }
    for (const e of errors) note(`script error: ${e}`, 0);
    total += found.size;
    console.log(`${found.size ? "✗" : "✓"} ${page}: ${widths} widths from ${FROM} to ${TO}px${hasZoom ? ", large view opened" : ""}${[...found].map(([p, ws]) => `\n    ${p}  [at ${ranges(ws)}]`).join("")}`);
    await ctx.close();
  }
  await browser.close();
  server.close();
  console.log(total ? `${total} problem(s)` : "no problems");
  process.exit(total ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
