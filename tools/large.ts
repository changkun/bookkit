// Check the open-large view on a phone with touch input, in headless Chrome.
//
//   bookkit large [pointer-page.html#fig-id plain-page.html#fig-id]
//
// The two figures to try are the book's choice: one that takes pointer input
// (a tap on the plot sets a parameter) and one that does not. They come from
// the command line or from the config key `large`:
//
//   large: { pointer: "en/foundations/10-optimization-pressure.html#fig-op-overopt-bon", param: "d",
//            plain: "en/foundations/10-optimization-pressure.html#fig-op-selection" }
//
// Builds nothing: run it on a built _site (or --site DIR). On a 390 px touch
// screen it opens one figure that takes pointer input and one that does not,
// pinches, pans with two fingers and with one, taps the plot while zoomed,
// and closes the view with the back gesture, the button, and Escape. It reports
// a failure when the view does not draw at the desktop width, a gesture does
// not zoom or pan, a pinch changes the figure, a tap lands on the wrong value,
// the page under the view scrolls, or the figure is not back as it was (with
// the state set in the view) after closing. On a desktop width it checks that
// no button is shown.
// Uses the Chromium that Playwright has cached; set CHROME=/path to override.

import { chromium, type Page, type CDPSession } from "playwright-core";
import { chromePath, serve } from "./site.ts";
import { loadConfig } from "../config.ts";

const argv = process.argv.slice(2);
const siteIdx = argv.indexOf("--site");
const SITE = siteIdx >= 0 ? argv[siteIdx + 1] : "_site";
const pages = argv.filter((a, i) => !a.startsWith("--") && (siteIdx < 0 || i !== siteIdx + 1));
const config = (await loadConfig()).large;
const pointer = pages[0] ?? config?.pointer;
const plain = pages[1] ?? config?.plain;
if (!pointer || !plain || !pointer.includes("#") || !plain.includes("#")) {
  console.error("usage: bookkit large <pointer-page.html#fig-id> <plain-page.html#fig-id>   (or set `large` in book.config.ts)");
  process.exit(2);
}
const [POINTER_PAGE, pointerId] = pointer.split("#");
const [PLAIN_PAGE, plainId] = plain.split("#");
const POINTER_FIG = `#${pointerId}`;
const PLAIN_FIG = `#${plainId}`;
// The parameter a tap on the pointer figure's plot sets.
const PARAM = config?.param ?? "d";

let failures = 0;
const check = (ok: boolean, what: string, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`);
};

type Pt = { x: number; y: number };
async function touch(cdp: CDPSession, from: Pt[], to: Pt[], steps = 8) {
  const at = (k: number) => from.map((p, i) => ({ x: p.x + ((to[i].x - p.x) * k) / steps, y: p.y + ((to[i].y - p.y) * k) / steps, id: i }));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let k = 1; k <= steps; k++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(k) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

const view = (tab: Page) => tab.evaluate(() => {
  const c = document.querySelector<HTMLElement>(".fig-large-canvas");
  const m = c?.style.transform.match(/translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/);
  const svg = c?.querySelector("svg");
  return {
    open: !!document.querySelector(".fig-large"),
    tx: m ? Number(m[1]) : NaN, ty: m ? Number(m[2]) : NaN, s: m ? Number(m[3]) : NaN,
    svgW: svg ? Number(svg.getAttribute("viewBox")?.split(/\s+/)[2]) : NaN,
    scrollY: window.scrollY,
  };
});

async function openFig(tab: Page, sel: string) {
  await tab.locator(`${sel} .fig`).scrollIntoViewIfNeeded();
  await tab.waitForFunction((s) => document.querySelector(`${s} .fig`)?.classList.contains("fig-ready"), sel);
  await tab.evaluate((s) => document.querySelector(s)!.scrollIntoView({ block: "center" }), sel);
  await tab.waitForTimeout(100);
  const y0 = await tab.evaluate(() => window.scrollY);
  const btn = tab.locator(`${sel} .fig-open`);
  check(await btn.isVisible(), `${sel}: the open-large button shows on a phone`);
  await btn.tap();
  await tab.waitForSelector(".fig-large");
  await tab.waitForTimeout(50);
  return y0;
}

async function phone(browser: Awaited<ReturnType<typeof chromium.launch>>, url: string, plainUrl: string) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const tab = await ctx.newPage();
  const errors: string[] = [];
  tab.on("pageerror", (e) => errors.push(String(e)));
  tab.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const cdp = await ctx.newCDPSession(tab);
  await tab.goto(url, { waitUntil: "networkidle" });

  // A figure that takes pointer input.
  const y0 = await openFig(tab, POINTER_FIG);
  const d0 = await tab.evaluate(([s, k]) => document.querySelector<HTMLElement>(`${s} .fig`)!.__fig!.params[k], [POINTER_FIG, PARAM]);
  let v = await view(tab);
  check(v.svgW === 660, "the view draws the figure at the desktop width", `viewBox width ${v.svgW}`);
  check(v.scrollY === y0, "opening leaves the page where it was", `${y0} -> ${v.scrollY}`);
  const fitS = v.s;
  check(fitS > 0.5 && fitS < 0.6, "the figure is fitted to the screen width", `scale ${fitS.toFixed(3)}`);

  const box = (await tab.locator(".fig-large-view").boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await touch(cdp, [{ x: cx - 40, y: cy }, { x: cx + 40, y: cy }], [{ x: cx - 120, y: cy }, { x: cx + 120, y: cy }]);
  v = await view(tab);
  check(v.s > fitS * 2.5, "a pinch zooms in", `scale ${fitS.toFixed(3)} -> ${v.s.toFixed(3)}`);
  const d1 = await tab.evaluate(([s, k]) => document.querySelector<HTMLElement>(`${s} .fig`)!.__fig!.params[k], [POINTER_FIG, PARAM]);
  check(d1 === d0, "a pinch leaves the figure's state alone", `d ${d0} -> ${d1}`);

  const before = v;
  await touch(cdp, [{ x: cx - 40, y: cy }, { x: cx + 40, y: cy }], [{ x: cx + 20, y: cy + 30 }, { x: cx + 100, y: cy + 30 }]);
  v = await view(tab);
  check(Math.abs(v.s - before.s) < 1e-6 && (v.tx !== before.tx || v.ty !== before.ty), "two fingers pan without zooming",
    `(${before.tx.toFixed(0)}, ${before.ty.toFixed(0)}) -> (${v.tx.toFixed(0)}, ${v.ty.toFixed(0)})`);

  // A tap on the plot while zoomed sets d from where it lands. The expected
  // value comes from the plot rectangle's box on screen, not from the
  // runtime's own mapping.
  const hit = await tab.evaluate(() => {
    const r = document.querySelector(".fig-large [data-fig-map]")!;
    const b = r.getBoundingClientRect();
    const vb = document.querySelector(".fig-large-view")!.getBoundingClientRect();
    const [, , dx0, dx1] = r.getAttribute("data-fig-map")!.split(",").map(Number);
    const left = Math.max(b.left, vb.left + 10), right = Math.min(b.right, vb.right - 10);
    const top = Math.max(b.top, vb.top + 10), bottom = Math.min(b.bottom, vb.bottom - 10);
    const x = (left + right) / 2, y = (top + bottom) / 2;
    return { x, y, want: dx0 + ((x - b.left) / b.width) * (dx1 - dx0), visible: right > left && bottom > top };
  });
  check(hit.visible, "part of the plot is on screen while zoomed");
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: hit.x, y: hit.y, id: 0 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await tab.waitForTimeout(50);
  const d2 = await tab.evaluate(([s, k]) => document.querySelector<HTMLElement>(`${s} .fig`)!.__fig!.params[k] as number, [POINTER_FIG, PARAM]);
  check(Math.abs(d2 - hit.want) <= 0.05, "a tap while zoomed lands on the value under the finger", `d ${d2}, expected ${hit.want.toFixed(3)}`);

  const bar = (await tab.locator(".fig-large-bar").boundingBox())!;
  await touch(cdp, [{ x: bar.x + 30, y: bar.y + bar.height / 2 }], [{ x: bar.x + 30, y: bar.y + bar.height / 2 + 300 }]);
  check((await view(tab)).scrollY === y0, "a drag on the view's bar does not scroll the page");

  await tab.goBack();
  await tab.waitForFunction(() => !document.querySelector(".fig-large"));
  const back = await tab.evaluate(([s, k]) => {
    const host = document.querySelector<HTMLElement>(`${s} .fig`)!;
    const svg = host.querySelector(".fig-stage svg");
    return {
      inHost: !!host.querySelector(".fig-stage"), width: Number(svg?.getAttribute("viewBox")?.split(/\s+/)[2]),
      d: host.__fig!.params[k], button: !(host.querySelector(".fig-open") as HTMLElement).hidden, scrollY: window.scrollY,
      minHeight: host.style.minHeight,
    };
  }, [POINTER_FIG, PARAM]);
  check(back.inHost && back.width < 660 && back.minHeight === "", "the back gesture closes the view and the figure is back in its column", `width ${back.width}`);
  check(back.d === d2, "the state set in the view stays after closing", `d ${back.d}`);
  check(back.button, "the button shows again after closing");
  check(back.scrollY === y0, "closing leaves the page where it was", `${y0} -> ${back.scrollY}`);

  // A figure that takes no pointer input: one finger pans.
  await tab.goto(plainUrl, { waitUntil: "networkidle" });
  const y1 = await openFig(tab, PLAIN_FIG);
  const fit2 = (await view(tab)).s;
  const box2 = (await tab.locator(".fig-large-view").boundingBox())!;
  const cx2 = box2.x + box2.width / 2, cy2 = box2.y + box2.height / 2;
  await touch(cdp, [{ x: cx2 - 30, y: cy2 }, { x: cx2 + 30, y: cy2 }], [{ x: cx2 - 120, y: cy2 }, { x: cx2 + 120, y: cy2 }]);
  const z = await view(tab);
  await touch(cdp, [{ x: cx2, y: cy2 }], [{ x: cx2 + 60, y: cy2 + 40 }]);
  const p1 = await view(tab);
  check(z.s > fit2 * 2 && Math.abs(p1.s - z.s) < 1e-6 && (p1.tx !== z.tx || p1.ty !== z.ty), "one finger pans a figure without pointer input",
    `scale ${fit2.toFixed(3)} -> ${z.s.toFixed(3)}, offset (${z.tx.toFixed(0)}, ${z.ty.toFixed(0)}) -> (${p1.tx.toFixed(0)}, ${p1.ty.toFixed(0)})`);
  await tab.locator(".fig-large-bar button", { hasText: /^(Fit|适应屏幕)$/ }).tap();
  check(Math.abs((await view(tab)).s - fit2) < 1e-6, "Fit returns to the fitted scale");
  await tab.locator(".fig-large-bar button", { hasText: /^(Close|关闭)$/ }).tap();
  await tab.waitForFunction(() => !document.querySelector(".fig-large"));
  check((await view(tab)).scrollY === y1, "the close button closes the view and leaves the page where it was");

  await openFig(tab, PLAIN_FIG);
  await tab.keyboard.press("Escape");
  await tab.waitForFunction(() => !document.querySelector(".fig-large"), null, { timeout: 3000 }).catch(() => {});
  check(!(await view(tab)).open, "Escape closes the view");
  check((await view(tab)).scrollY === y1, "and leaves the page where it was");
  check(errors.length === 0, "no page errors", errors.join(" | "));
  await ctx.close();
}

async function desktop(browser: Awaited<ReturnType<typeof chromium.launch>>, url: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const tab = await ctx.newPage();
  await tab.goto(url, { waitUntil: "networkidle" });
  await tab.locator(`${POINTER_FIG} .fig`).scrollIntoViewIfNeeded();
  await tab.waitForFunction((s) => document.querySelector(`${s} .fig`)?.classList.contains("fig-ready"), POINTER_FIG);
  check(!(await tab.locator(`${POINTER_FIG} .fig-open`).isVisible()), "no open-large button at desktop width");
  await ctx.close();
}

async function main() {
  const server = await serve(SITE);
  const browser = await chromium.launch({ executablePath: chromePath() });
  try {
    await phone(browser, server.url + POINTER_PAGE, server.url + PLAIN_PAGE);
    await desktop(browser, server.url + POINTER_PAGE);
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? `${failures} failed` : "all passed");
  process.exit(failures ? 1 : 0);
}

main();
