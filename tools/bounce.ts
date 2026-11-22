// Check the fixed header under an overscroll gesture: the header stays where
// it is, the window scrolls, and the page keeps its elastic scroll. Run from
// the book's root, on a built site:
//
//   bookkit bounce [page.html] [--site <dir>] [--base /sub/path/] [--shots <dir>]
//
// What it checks, in headless Chromium:
//
//   1. By the page's own styles: the header is position: fixed; neither the
//      root nor the body sets overscroll-behavior; nothing between the article
//      and the body scrolls on its own, so it is the window that scrolls.
//   2. At the top of the page, a scroll gesture past the top is synthesized
//      over the DevTools protocol (Input.synthesizeScrollGesture, yDistance
//      > 0, speed 250, source "mouse") and the screen is captured while it
//      runs. window.scrollY must stay 0, and the header's pixels must be the
//      same in every capture. Whether the content below it moved is reported:
//      it moves where the browser draws the elastic overscroll, and a browser
//      that does not draw it shows no movement.
//   3. A gesture the other way scrolls the window: scrollY grows, and the
//      header's pixels are still the same.
//
// Uses the Chromium that Playwright has cached; set CHROME=/path to override.
// Exit status 1 when a check fails. --shots saves the captures.

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type CDPSession, type Page } from "playwright-core";
import { chromePath, serve } from "./site.ts";

const argv = process.argv.slice(2);
const VALUED = ["--site", "--base", "--shots"];
const value = (f: string, d?: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const SITE = value("--site", "_site")!;
const BASE = value("--base", "/")!;
const SHOTS = value("--shots");
const page = argv.filter((a, i) => !a.startsWith("--") && !VALUED.includes(argv[i - 1]))[0]
  ?? (existsSync(join(SITE, "index.html")) ? "index.html" : readdirSync(SITE).filter((f) => f.endsWith(".html")).sort()[0]);

let failures = 0;
const check = (ok: boolean, what: string, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`);
};

interface Frame { header: string; content: string; scrollY: number; headerTop: number }

// One gesture, with the whole window captured while it runs. (A capture of a
// clipped region would set the window's metrics for a moment and stop the
// gesture, so the bands are cut from whole captures afterwards.)
async function gesture(tab: Page, helper: Page, cdp: CDPSession, yDistance: number, top: number, name: string): Promise<Frame[]> {
  const { width, height } = tab.viewportSize()!;
  const shots: Array<{ png: string; scrollY: number; headerTop: number }> = [];
  const capture = async () => {
    const png = (await cdp.send("Page.captureScreenshot", { format: "png" })).data;
    const at = await tab.evaluate(() => ({ scrollY: window.scrollY, headerTop: document.querySelector(".topbar")!.getBoundingClientRect().top }));
    shots.push({ png, ...at });
  };
  await capture();
  let running = true;
  const done = cdp.send("Input.synthesizeScrollGesture", { x: Math.round(width * 0.6), y: Math.round(height / 2), yDistance, speed: 250, gestureSourceType: "mouse" }).finally(() => { running = false; });
  while (running) await capture();
  await done;
  await capture();
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    [0, Math.floor(shots.length / 2), shots.length - 1].forEach((k, i) => writeFileSync(join(SHOTS, `bounce-${name}-${i}.png`), Buffer.from(shots[k].png, "base64")));
  }
  // The pixels of the header's band and of a band of the content below it, as two digests per capture.
  const frames: Frame[] = [];
  for (const sh of shots) {
    const d = await helper.evaluate(async ({ png, top }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      const digest = (y: number, h: number) => { let x = 2166136261; for (const v of g.getImageData(0, y, img.width, h).data) x = Math.imul(x ^ v, 16777619); return String(x >>> 0); };
      return { header: digest(0, top), content: digest(top, Math.min(300, img.height - top)) };
    }, { png: sh.png, top });
    frames.push({ ...d, scrollY: sh.scrollY, headerTop: sh.headerTop });
  }
  return frames;
}

async function main() {
  const server = await serve(SITE, BASE);
  const browser = await chromium.launch({ executablePath: chromePath() });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const tab = await ctx.newPage();
    const res = await tab.goto(server.url + page, { waitUntil: "networkidle" });
    if (!res || !res.ok()) { console.log(`FAIL ${page}: not found under ${BASE}`); process.exit(1); }
    await tab.evaluate(() => document.fonts.ready.then(() => undefined));
    console.log(`${page} at 1280 x 800`);

    // 1. The page's own styles.
    const css = await tab.evaluate(() => {
      const bar = document.querySelector(".topbar");
      const os = (e: Element) => { const cs = getComputedStyle(e); return `${cs.overscrollBehaviorX} ${cs.overscrollBehaviorY}`; };
      const scrollers: string[] = [];
      for (let e = document.querySelector(".article")?.parentElement; e && e !== document.body; e = e.parentElement) {
        const o = getComputedStyle(e).overflowY;
        if (o === "auto" || o === "scroll") scrollers.push(`${e.tagName.toLowerCase()}.${e.className}`);
      }
      return {
        bar: bar ? getComputedStyle(bar).position : "(no .topbar)", top: bar ? Math.round(bar.getBoundingClientRect().bottom) : 0,
        root: os(document.documentElement), body: os(document.body), scrollers,
        scrollable: document.documentElement.scrollHeight - window.innerHeight,
      };
    });
    check(css.bar === "fixed", "the header is fixed to the window", `position: ${css.bar}`);
    check(css.root === "auto auto" && css.body === "auto auto", "neither the root nor the body sets overscroll-behavior", `root ${css.root}; body ${css.body}`);
    check(!css.scrollers.length, "the main content has no scrolling box of its own; the window scrolls", css.scrollers.join(", "));
    if (css.scrollable < 300) console.log(`note the page is only ${css.scrollable}px taller than the window; choose a longer page for the scroll check`);

    const cdp = await ctx.newCDPSession(tab);
    const helper = await ctx.newPage(); // decodes the captures
    await tab.bringToFront();
    // 2. Past the top.
    await tab.evaluate(() => window.scrollTo(0, 0));
    const up = await gesture(tab, helper, cdp, 400, css.top, "overscroll");
    check(up.every((f) => f.scrollY === 0), "scrollY stays 0 while the gesture pulls past the top", `max ${Math.max(...up.map((f) => f.scrollY))}`);
    check(up.every((f) => f.headerTop === 0) && new Set(up.map((f) => f.header)).size === 1, "the header does not move during the gesture", `${up.length} captures, ${new Set(up.map((f) => f.header)).size} distinct of the header`);
    const moved = new Set(up.map((f) => f.content)).size;
    console.log(`${moved > 1 ? "ok  " : "note"} the content below the header ${moved > 1 ? `moved during the gesture (${moved} distinct captures of ${up.length})` : `did not move in ${up.length} captures: this browser drew no elastic overscroll, so the elastic part is not shown here`}`);

    // 3. The other way: the window scrolls under the header.
    const down = await gesture(tab, helper, cdp, -400, css.top, "scroll");
    const end = down[down.length - 1].scrollY;
    check(end > 0, "a gesture the other way scrolls the window", `scrollY ${end}`);
    check(down.every((f) => f.headerTop === 0) && new Set(down.map((f) => f.header)).size === 1, "the header does not move while the window scrolls", `${down.length} captures, ${new Set(down.map((f) => f.header)).size} distinct of the header`);
    check(new Set(down.map((f) => f.content)).size > 1, "the content moves under the header");
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? `${failures} failed` : "all passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
