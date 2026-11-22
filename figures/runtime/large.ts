// Open large: on a phone a figure is drawn at the column width, so its labels
// are small and its marks close together. The button under such a figure opens
// it over the whole screen. The figure's own stage and controls move into that
// view, so both stay bound to the one state; the stage is drawn at the desktop
// width and scaled to the screen, and two fingers (or a trackpad pinch, or the
// wheel with Ctrl) zoom and pan it. One finger pans as well when the figure
// takes no pointer input of its own; otherwise one finger stays the figure's.
// Pointer mapping goes through getScreenCTM, which includes the scale, so drags
// on the figure stay correct. The view closes with its button, Escape, or the
// back gesture, and puts everything back where it was; the page under it does
// not scroll.

import { tr, type Lang } from "../types.ts";
import type { ParamRecord } from "../lib/params.ts";
import { STATIC_WIDTHS } from "../static.ts";
import { h } from "./controls.ts";

export const LARGE_LABELS = {
  open: { en: "Open large", zh: "放大查看" },
  fit: { en: "Fit", zh: "适应屏幕" },
  close: { en: "Close", zh: "关闭" },
};

// The view draws the figure at the desktop width, the layout its labels were
// set for; a column narrower than this gets the button.
export const LARGE_WIDTH = STATIC_WIDTHS.wide;

// Zoom runs from the scale that fits the whole figure up to this many CSS
// pixels per figure pixel (labels drawn at 12px reach 48px).
const MAX_SCALE = 4;
// Space kept between the fitted figure and the edges of the view, in pixels.
const MARGIN = 8;

export interface LargeTarget {
  host: HTMLElement;
  stage: HTMLElement;
  // Controls, hint, and transport, in their order in the figure; they move
  // to the panel under the view.
  panel: HTMLElement[];
  title: string;
  lang: Lang;
  // One finger pans the view only when the figure takes no pointer input.
  onePointerPans: boolean;
  // The button that opened the view; focus returns to it on closing.
  opener: HTMLElement;
  // Called after the stage and controls are back in the figure.
  onClose(): void;
  draw(): void;
  // The figure's state, read before a finger reaches the figure and put back
  // when a second finger makes the touch a pinch.
  snapshot(): ParamRecord;
  restore(p: ParamRecord): void;
}

export function openLarge(target: LargeTarget): void {
  const { host, stage, lang } = target;

  const root = h("div", "fig-large");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", target.title);
  const bar = h("div", "fig-large-bar");
  const title = h("span", "fig-large-title", target.title);
  const fitBtn = h("button", "fig-btn fig-btn-quiet", tr(LARGE_LABELS.fit, lang));
  fitBtn.type = "button";
  const closeBtn = h("button", "fig-btn fig-btn-quiet", tr(LARGE_LABELS.close, lang));
  closeBtn.type = "button";
  bar.append(title, fitBtn, closeBtn);
  const view = h("div", "fig-large-view");
  const canvas = h("div", "fig-large-canvas");
  canvas.style.width = `${LARGE_WIDTH}px`;
  view.append(canvas);
  const panel = h("div", "fig-large-panel");
  root.append(bar, view);

  // Each moved node leaves a marker in the figure, and the figure keeps its
  // height, so the page does not reflow under the view or on closing.
  host.style.minHeight = `${host.offsetHeight}px`;
  const moved = [stage, ...target.panel].map((node) => {
    const mark = document.createComment("fig-large");
    node.replaceWith(mark);
    return { node, mark };
  });
  canvas.append(stage);
  if (target.panel.length) {
    panel.append(...target.panel);
    root.append(panel);
  }
  document.body.append(root);
  target.draw();

  // Scale and offset of the canvas inside the view, in CSS pixels.
  let s = 1, tx = 0, ty = 0, fitScale = 1;
  const apply = () => { canvas.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`; };
  const clamp = () => {
    const vw = view.clientWidth, vh = view.clientHeight;
    const cw = canvas.offsetWidth * s, ch = canvas.offsetHeight * s;
    tx = cw + 2 * MARGIN <= vw ? (vw - cw) / 2 : Math.min(MARGIN, Math.max(vw - cw - MARGIN, tx));
    ty = ch + 2 * MARGIN <= vh ? (vh - ch) / 2 : Math.min(MARGIN, Math.max(vh - ch - MARGIN, ty));
  };
  const fit = () => {
    const vw = view.clientWidth - 2 * MARGIN, vh = view.clientHeight - 2 * MARGIN;
    fitScale = Math.max(0.05, Math.min(vw / canvas.offsetWidth, vh / canvas.offsetHeight));
    s = fitScale;
    clamp();
    apply();
  };
  const limit = (v: number) => Math.min(Math.max(MAX_SCALE, fitScale), Math.max(fitScale, v));
  // Zoom to `next`, keeping the point under (cx, cy) of the view in place.
  const zoomAt = (next: number, cx: number, cy: number) => {
    const n = limit(next);
    const px = (cx - tx) / s, py = (cy - ty) / s;
    s = n;
    tx = cx - px * s;
    ty = cy - py * s;
    clamp();
    apply();
  };
  fit();

  // Gestures. Pointers are tracked in view coordinates; two of them pinch and
  // pan together, around the content point first under their midpoint.
  const pts = new Map<number, { x: number; y: number }>();
  let pinch: { d: number; s: number; px: number; py: number } | undefined;
  let pan: { x: number; y: number; tx: number; ty: number } | undefined;
  let before: ParamRecord | undefined;
  // Capture phase: this runs before the figure's own pointerdown, so the
  // state it reads is the state before the touch.
  view.addEventListener("pointerdown", () => { if (pts.size === 0) before = target.snapshot(); }, { capture: true });
  const local = (ev: PointerEvent) => {
    const r = view.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  const pair = () => {
    const [a, b] = [...pts.values()];
    return { d: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };
  const startPinch = () => {
    const { d, mx, my } = pair();
    pinch = { d, s, px: (mx - tx) / s, py: (my - ty) / s };
    pan = undefined;
  };
  // One-finger pan captures the pointer only once it has moved, so a tap
  // still reaches the element under it (a data-fig-set label, say).
  const startPan = (q: { x: number; y: number }) => { pan = { x: q.x, y: q.y, tx, ty }; };
  view.addEventListener("pointerdown", (ev) => {
    const q = local(ev);
    pts.set(ev.pointerId, q);
    if (pts.size === 2) {
      // A second finger turns a drag on the figure into a pinch: the figure's
      // own drag is cancelled, and whatever the first finger changed is undone.
      for (const id of pts.keys()) {
        if (id !== ev.pointerId) stage.dispatchEvent(new PointerEvent("pointercancel", { pointerId: id }));
      }
      if (before && !target.onePointerPans) target.restore(before);
      if (!view.hasPointerCapture(ev.pointerId)) view.setPointerCapture(ev.pointerId);
      startPinch();
    } else if (pts.size === 1 && target.onePointerPans) startPan(q);
  });
  view.addEventListener("pointermove", (ev) => {
    if (!pts.has(ev.pointerId)) return;
    const q = local(ev);
    pts.set(ev.pointerId, q);
    if (pinch && pts.size >= 2) {
      const { d, mx, my } = pair();
      s = limit(pinch.s * (d / pinch.d));
      tx = mx - pinch.px * s;
      ty = my - pinch.py * s;
      clamp();
      apply();
    } else if (pan && pts.size === 1) {
      if (!view.hasPointerCapture(ev.pointerId) && Math.hypot(q.x - pan.x, q.y - pan.y) > 4) view.setPointerCapture(ev.pointerId);
      tx = pan.tx + (q.x - pan.x);
      ty = pan.ty + (q.y - pan.y);
      clamp();
      apply();
    }
  });
  const lift = (ev: PointerEvent) => {
    if (!pts.delete(ev.pointerId)) return;
    if (pts.size >= 2) startPinch();
    else {
      pinch = undefined;
      const rest = [...pts.values()][0];
      pan = rest && target.onePointerPans ? { x: rest.x, y: rest.y, tx, ty } : undefined;
    }
  };
  view.addEventListener("pointerup", lift);
  view.addEventListener("pointercancel", lift);
  view.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const r = view.getBoundingClientRect();
    if (ev.ctrlKey) zoomAt(s * Math.exp(-ev.deltaY * 0.01), ev.clientX - r.left, ev.clientY - r.top);
    else {
      tx -= ev.deltaX;
      ty -= ev.deltaY;
      clamp();
      apply();
    }
  }, { passive: false });
  // Outside the scrolling panel nothing scrolls, so a wheel there must not
  // reach the page.
  root.addEventListener("wheel", (ev) => {
    if (!panel.contains(ev.target as Node)) ev.preventDefault();
  }, { passive: false });

  // Closing. The view takes a history entry, so the back gesture closes it;
  // the button and Escape go back through that entry.
  let pushed = false;
  try {
    history.pushState(history.state, "");
    pushed = true;
  } catch { /* a sandboxed page may refuse; the view then closes directly */ }
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    removeEventListener("popstate", close);
    removeEventListener("resize", fit);
    for (const { node, mark } of moved) mark.replaceWith(node);
    root.remove();
    host.style.minHeight = "";
    target.onClose();
    target.opener.focus({ preventScroll: true });
  };
  const requestClose = () => { if (pushed) history.back(); else close(); };
  addEventListener("popstate", close);
  addEventListener("resize", fit);
  closeBtn.addEventListener("click", requestClose);
  fitBtn.addEventListener("click", fit);
  root.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { ev.preventDefault(); requestClose(); return; }
    if (ev.key !== "Tab") return;
    // Focus stays inside the view while it is open.
    const items = [...root.querySelectorAll<HTMLElement>("button, input, select, [tabindex]:not([tabindex='-1'])")]
      .filter((el) => !el.hidden && !(el as HTMLButtonElement).disabled);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });
  closeBtn.focus({ preventScroll: true });
}
