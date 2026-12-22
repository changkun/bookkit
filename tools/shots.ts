// Screenshot pages of the built site and check them. Run from the book's root:
//
//   bookkit shots en/gp/02-gp-regression.html [more pages...]
//   bookkit shots --all            every page at both widths, checks only, no images
//   bookkit shots --fig gp-posterior en/gp/02-gp-regression.html
//   bookkit shots --site <dir> --shots <dir>   another built site, another output folder
//   bookkit shots --base /minterp/ --all       serve the site under a sub-path, as its host will
//   bookkit shots --open en/x.html             open every folded box (solutions, hints) first
//
// For each page: load it at 1280 px (light) and 390 px (dark), wait for every
// figure on the page to hydrate, and report figures that failed (data-fig-
// error), console errors, horizontal page overflow, a squeezed text column on
// a phone, KaTeX errors, and missing cross-references. A load that the browser
// cut off because this machine's network changed is done again (up to four
// loads); only an error that is still there on the last one is reported. Screenshots go to
// .cache/shots/. With --fig NAME, only that figure's element is captured, plus
// a static (no script) render, plus one capture per entry in the module's
// `snapshots` (toggled and clamped states), each checked for figure errors and
// page overflow and saved as ...-NAME-i-SNAPSHOT.png. The page's fixed header is
// hidden in these, since it would lie over the top of a figure taller than the
// window, where the sliders are.
// Uses the Chromium that Playwright has cached; set CHROME=/path to override.

import { mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { chromePath, serve } from "./site.ts";
import { loadConfig } from "../config.ts";

const argv = process.argv.slice(2);
const siteIdx = argv.indexOf("--site");
const SITE = siteIdx >= 0 ? argv[siteIdx + 1] : "_site";
const shotsIdx = argv.indexOf("--shots");
const OUT = shotsIdx >= 0 ? argv[shotsIdx + 1] : ".cache/shots";
const baseIdx = argv.indexOf("--base");
const BASE = baseIdx >= 0 ? argv[baseIdx + 1] : "/";
const skip = new Set([...[siteIdx, siteIdx + 1, shotsIdx, shotsIdx + 1].filter((i, k) => (k < 2 ? siteIdx >= 0 : shotsIdx >= 0)), ...(baseIdx >= 0 ? [baseIdx, baseIdx + 1] : [])]);
const args = argv.filter((_, i) => !skip.has(i));
const all = args.includes("--all");
// A folded box hides its text from the checks and the pictures: with --open every
// <details> of the page is opened before the page is scrolled, checked, and captured.
const open = args.includes("--open");
const figIdx = args.indexOf("--fig");
const figName = figIdx >= 0 ? args[figIdx + 1] : undefined;
const pages = args.filter((a, i) => !a.startsWith("--") && (figIdx < 0 || i !== figIdx + 1));

function allPages(dir = SITE, prefix = ""): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== "assets") out.push(...allPages(p, `${prefix}${f}/`)); }
    // A page that only forwards (the root to the first edition, the directory of a
    // translation without a landing page to its first page) is not a page to check.
    else if (f.endsWith(".html") && !/<meta http-equiv="refresh"/.test(readFileSync(p, "utf8").slice(0, 400))) out.push(`${prefix}${f}`);
  }
  return out;
}

// The page while one figure is captured: without the header, which stays at the top of the window.
const ALONE = ".topbar { visibility: hidden !important; }";

// What Chromium reports for a request it dropped because the network of the machine changed.
const CUT = /net::ERR_(NETWORK_CHANGED|INTERNET_DISCONNECTED|CONNECTION_RESET|NETWORK_IO_SUSPENDED|ADDRESS_UNREACHABLE)|the page did not finish loading/;

async function main() {
  const list = all ? allPages() : pages;
  if (!list.length) { console.error("usage: bookkit shots <page.html ...> | --all"); process.exit(2); }
  mkdirSync(OUT, { recursive: true });
  const server = await serve(SITE, BASE);
  const browser = await chromium.launch({ executablePath: chromePath() });
  let problems = 0;
  const configs = [{ w: 1280, scheme: "light" as const }, { w: 390, scheme: "dark" as const }];
  for (const page of list) {
    for (const cfg of configs) {
     // One load of the page, with everything the checks below read from it.
     const load = async () => {
      const ctx = await browser.newContext({ viewport: { width: cfg.w, height: 900 }, colorScheme: cfg.scheme, deviceScaleFactor: 1 });
      // The scheme is the reader's choice too, so a site that opens light by default is checked dark.
      await ctx.addInitScript((scheme) => { try { localStorage.setItem("theme", scheme); } catch { /* no storage */ } }, cfg.scheme);
      const tab = await ctx.newPage();
      const errors: string[] = [];
      tab.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      tab.on("pageerror", (e) => errors.push(String(e)));
      await tab.goto(server.url + page, { waitUntil: "networkidle" }).catch((e) => errors.push(`the page did not finish loading: ${String(e).split("\n")[0]}`));
      if (open) await tab.evaluate(() => { for (const d of document.querySelectorAll("details")) d.open = true; });
      // Scroll through so every figure hydrates, then wait for them.
      await tab.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); }
        window.scrollTo(0, 0);
      });
      await tab.waitForFunction(() => [...document.querySelectorAll(".fig[data-figure]")].every((f) => f.classList.contains("fig-ready") || (f as HTMLElement).dataset.figError), null, { timeout: 15000 }).catch(() => errors.push("timeout waiting for figures to hydrate"));
      const report = await tab.evaluate(() => ({
        figErrors: [...document.querySelectorAll<HTMLElement>(".fig[data-fig-error]")].map((f) => `${f.dataset.figure}: ${f.dataset.figError}`),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        // The text column should use the width it has: a layout rule that keeps
        // a hidden column on a phone squeezes the text without overflowing.
        articleWidth: Math.round(document.querySelector(".article")?.getBoundingClientRect().width ?? window.innerWidth),
        culprits: (() => {
          const out: string[] = [];
          for (const e of document.querySelectorAll<HTMLElement>("main *")) {
            const r = e.getBoundingClientRect();
            if (r.right > window.innerWidth + 1 && !e.closest(".table-wrap, .math-body, pre")) {
              const fig = e.closest<HTMLElement>(".fig[data-figure]")?.dataset.figure;
              out.push(`${fig ? `figure ${fig}: ` : ""}${e.tagName.toLowerCase()}.${(e.className && typeof e.className === "string" ? e.className : "").split(" ")[0]} right=${Math.round(r.right)}`);
            }
          }
          return [...new Set(out)].slice(0, 5);
        })(),
        katex: document.querySelectorAll(".math-error").length,
        xref: document.querySelectorAll(".xref-missing").length,
        figs: document.querySelectorAll(".fig[data-figure]").length,
      }));
      return { ctx, tab, errors, report };
     };
      // The site is served from this machine, so a request that the browser gave up because
      // the machine's own network changed meanwhile (Wi-Fi that renews, a phone's hotspot)
      // says nothing about the page. Such a load is done again, at most three more times.
      let seen = await load();
      for (let again = 0; again < 3 && seen.errors.some((e) => CUT.test(e)); again++) {
        await seen.ctx.close();
        await new Promise((r) => setTimeout(r, 1500));
        seen = await load();
      }
      const { ctx, tab, errors, report } = seen;
      const tag = `${page} @${cfg.w} ${cfg.scheme}`;
      const issues = [
        ...report.figErrors.map((e) => `figure error ${e}`),
        ...errors.map((e) => `console: ${e.slice(0, 200)}`),
        report.overflow > 1 ? `page overflows horizontally by ${report.overflow}px (${report.culprits.join("; ")})` : "",
        report.katex ? `${report.katex} KaTeX errors` : "",
        cfg.w < 600 && report.articleWidth < cfg.w - 48 ? `text column is ${report.articleWidth}px wide in a ${cfg.w}px window` : "",
        report.xref ? `${report.xref} unresolved cross-references` : "",
      ].filter(Boolean);
      problems += issues.length;
      console.log(`${issues.length ? "✗" : "✓"} ${tag} (${report.figs} figures)${issues.map((i) => `\n    ${i}`).join("")}`);
      if (!all) {
        const base = `${OUT}/${page.replace(/[\/.]/g, "_")}-${cfg.w}-${cfg.scheme}`;
        if (figName) {
          const els = await tab.$$(`.fig[data-figure="${figName}"]`);
          const snaps = Object.entries((await figureModule(figName)).snapshots ?? {});
          for (let i = 0; i < els.length; i++) {
            const shoot = async (path: string) => {
              await els[i].scrollIntoViewIfNeeded();
              await els[i].evaluate((e) => e.closest("figure")?.scrollIntoView({ block: "center" }));
              await (await els[i].evaluateHandle((e) => e.closest("figure") ?? e)).asElement()!.screenshot({ path, style: ALONE });
            };
            await shoot(`${base}-${figName}-${i}.png`);
            // Each snapshot starts from the embedded parameters, as a reader would.
            const start = await els[i].evaluate((e) => (e as HTMLElement & { __fig?: { params: Record<string, unknown> } }).__fig?.params);
            if (!start) continue;
            for (const [name, snap] of snaps) {
              await applyParams(els[i], snap({ ...start }));
              const state = await tab.evaluate((fig) => ({
                error: document.querySelector<HTMLElement>(`.fig[data-figure="${fig}"][data-fig-error]`)?.dataset.figError ?? "",
                overflow: document.documentElement.scrollWidth - window.innerWidth,
              }), figName);
              const bad = [state.error ? `figure error ${state.error}` : "", state.overflow > 1 ? `page overflows by ${state.overflow}px` : ""].filter(Boolean);
              problems += bad.length;
              console.log(`  ${bad.length ? "✗" : "✓"} ${figName} ${i} ${name}${bad.map((b) => `; ${b}`).join("")}`);
              await shoot(`${base}-${figName}-${i}-${name}.png`);
              await applyParams(els[i], start);
            }
          }
        } else {
          // Segments of one tall viewport each, readable without stitching.
          const H = await tab.evaluate(() => document.documentElement.scrollHeight);
          const seg = cfg.w > 600 ? 1300 : 1500;
          const maxSegs = Number(process.env.SEGS ?? 40);
          for (let i = 0, y = 0; y < H && i < maxSegs; i++, y += seg) {
            await tab.screenshot({ path: `${base}-${String(i).padStart(2, "0")}.png`, fullPage: true, clip: { x: 0, y, width: cfg.w, height: Math.min(seg, H - y) } });
          }
        }
      }
      await ctx.close();
    }
    if (figName && !all) {
      // Static render: no script.
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, javaScriptEnabled: false, deviceScaleFactor: 2 });
      const tab = await ctx.newPage();
      await tab.goto(server.url + page, { waitUntil: "networkidle" });
      const els = await tab.$$(`.fig[data-figure="${figName}"]`);
      for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: `${OUT}/${page.replace(/[\/.]/g, "_")}-static-${figName}-${i}.png`, style: ALONE });
      await ctx.close();
    }
  }
  await browser.close();
  server.close();
  console.log(problems ? `${problems} problem(s)` : "no problems");
  if (problems) process.exit(1);
}

type Snapshot = (p: Record<string, unknown>) => Record<string, unknown>;

// The figure module itself, for its snapshot functions (pure: params in, params out).
async function figureModule(name: string): Promise<{ snapshots?: Record<string, Snapshot> }> {
  const dir = (await loadConfig()).figures;
  if (!dir) return {};
  return (await import(pathToFileURL(resolve(dir, `${name}.ts`)).href)).default ?? {};
}

// Set every parameter that differs, one at a time through the figure's own handle, then
// wait two frames for the redraw.
async function applyParams(el: import("playwright-core").ElementHandle, next: Record<string, unknown>) {
  await el.evaluate((e, nx) => {
    const f = (e as HTMLElement & { __fig?: { params: Record<string, unknown>; set(k: string, v: unknown): void } }).__fig!;
    for (const [k, v] of Object.entries(nx)) if (f.params[k] !== v) f.set(k, v as never);
  }, next);
  await el.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

main().catch((e) => { console.error(e); process.exit(1); });
