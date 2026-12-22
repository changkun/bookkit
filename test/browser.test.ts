// What only a browser can tell: how the stylesheet lays a page out, and what the
// screenshot tool captures. Skipped where Playwright has no Chromium.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { chromePath, serve } from "../tools/site.ts";
import { build, copyBook, FIXTURES, KIT } from "./helpers.ts";

const chrome = chromePath() ?? chromium.executablePath();
const skip = existsSync(chrome) ? false : "no Chromium";

test("a displayed formula on a phone: the number moves below, a fraction is whole, a long one scrolls", { skip }, async () => {
  const book = copyBook(join(FIXTURES, "classic"), "browser-math");
  const long = Array.from({ length: 9 }, (_, i) => `x_{${i + 1}} y_{${i + 1}}`);
  const formula = (id: string, tex: string) => `\n$$\n${tex}\n$$ {#eq-${id}}\n`;
  appendFileSync(join(book, "en/part/02-more.md"), [
    formula("short", "a = b"),
    formula("fits", long.slice(0, 7).join(" + ")),
    formula("long", `${long.join(" + ")} + ${long.join(" + ")}`),
    formula("frac", String.raw`\frac{a}{b}`),
    ...["theorem", "algorithm", "proof", "solution"].map((kind) => `\n::: {.${kind}}\n\n$$\n${long.join(" + ")}\n$$\n\n:::\n`),
  ].join("\n"));
  const built = build(book);
  assert.equal(built.status, 0, built.log);
  const server = await serve(built.out);
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    const seen = async (width: number) => {
      const tab = await browser.newPage({ viewport: { width, height: 900 } });
      await tab.goto(`${server.url}en/part/02-more.html`, { waitUntil: "networkidle" });
      const out = await tab.evaluate(() => {
        const box = (e: Element) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, right: r.right }; };
        const eq = (id: string) => {
          const e = document.getElementById(`eq-${id}`)!, body = e.querySelector(".math-body")!, num = e.querySelector(".eq-num")!;
          return { all: box(e), body: box(body), num: box(num), scrolls: body.scrollWidth > body.clientWidth, cut: body.scrollHeight - body.clientHeight };
        };
        // The color painted behind an element, and the one its scroll shadow is covered with.
        const colors = (kind: string) => {
          const body = document.querySelector(`.callout-${kind} .math-body`)!;
          let e: Element | null = body.parentElement;
          while (e && /^rgba\(.*, 0\)$|^transparent$/.test(getComputedStyle(e).backgroundColor)) e = e.parentElement;
          return { behind: e ? getComputedStyle(e).backgroundColor : "", cover: getComputedStyle(body).backgroundImage };
        };
        return {
          short: eq("short"), fits: eq("fits"), long: eq("long"), frac: eq("frac"),
          callouts: ["theorem", "algorithm", "proof", "solution"].map((k) => ({ kind: k, ...colors(k) })),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      await tab.close();
      return out;
    };
    const beside = (e: { body: { top: number; bottom: number }; num: { top: number; bottom: number } }) => e.num.top >= e.body.top && e.num.bottom <= e.body.bottom;
    const phone = await seen(390), wide = await seen(1280);
    for (const page of [phone, wide]) {
      assert.ok(page.overflow <= 0);
      assert.ok(beside(page.short) && beside(page.frac));
      for (const e of [page.short, page.fits, page.long, page.frac]) {
        assert.ok(Math.abs(e.num.right - e.all.right) < 1, "the number is at the right edge");
        assert.ok(e.cut <= 0, `${e.cut}px of a formula cut off below`);
      }
      assert.ok(page.long.scrolls && !page.fits.scrolls);
      for (const c of page.callouts) assert.ok(c.cover.startsWith(`linear-gradient(to right, ${c.behind} 30%`), `${c.kind}: ${c.cover.slice(0, 80)} on ${c.behind}`);
    }
    assert.ok(beside(wide.fits));
    for (const e of [phone.fits, phone.long, wide.long]) assert.ok(e.num.top >= e.body.bottom, "the number is under the formula");
  } finally {
    await browser.close();
    server.close();
  }
});

test("a picture of one figure shows it whole, without the page's header over it", { skip }, async () => {
  const book = copyBook(join(FIXTURES, "classic"), "browser-shots");
  // A figure taller than the window, and a header that is easy to find in a picture.
  const module = join(book, "src/figures/demo-wave.ts");
  writeFileSync(module, readFileSync(module, "utf8").replace("height: 180", "height: 1100"));
  const built = build(book);
  assert.equal(built.status, 0, built.log);
  appendFileSync(join(built.out, "assets/book.css"), "\n.topbar { background: rgb(255, 0, 0) !important; }\n");
  const shots = join(book, ".cache/shots");
  const r = spawnSync(process.execPath, [join(KIT, "bin/bookkit.ts"), "shots", "--fig", "demo-wave", "en/part/01-waves.html"], { cwd: book, encoding: "utf8", env: { ...process.env, CHROME: chrome } });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  const files = readdirSync(shots).filter((f) => f.endsWith(".png"));
  assert.equal(files.length, 3, files.join(" ")); // 1280, 390, and without script
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    const tab = await browser.newPage();
    for (const f of files) {
      const seen = await tab.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
        c.drawImage(img, 0, 0);
        const px = c.getImageData(0, 0, img.width, img.height).data;
        let red = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i] === 255 && px[i + 1] === 0 && px[i + 2] === 0) red++;
        return { red, height: img.height };
      }, `data:image/png;base64,${readFileSync(join(shots, f)).toString("base64")}`);
      assert.ok(seen.height > 1100, `${f} is ${seen.height}px high`);
      assert.equal(seen.red, 0, `${f} shows the header`);
    }
  } finally {
    await browser.close();
  }
});
