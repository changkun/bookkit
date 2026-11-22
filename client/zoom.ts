// A figure of a note, opened large. The build wraps each figure in a button
// (.note-fig-open); a click, Enter, or Space puts a copy of the picture over
// the whole window, where it can be moved and enlarged:
//
//   wheel, or a pinch on a trackpad     zoom about the pointer
//   drag (mouse, or one finger)         move
//   pinch with two fingers              zoom about the fingers
//   double click, double tap, 0         back to the fitted size
//   + and -, or the buttons             zoom about the middle
//   Esc, or Close                       close; focus returns to the figure
//
// The picture is sized, not scaled: an SVG is drawn again at each size, so it
// stays sharp. This is not the large view of an interactive figure
// (figures/runtime/large.ts), which redraws a figure module at another width.

const WORDS = document.documentElement.lang === "zh"
  ? { title: "放大的图片", zoomIn: "放大", zoomOut: "缩小", reset: "还原", close: "关闭" }
  : { title: "The figure, large", zoomIn: "Zoom in", zoomOut: "Zoom out", reset: "Reset", close: "Close" };

const MAX = 12; // times the fitted size
const MIN = 0.5;

interface View { s: number; x: number; y: number }

export interface ZoomHandle { view(): View & { w: number; h: number }; zoomBy(f: number): void; reset(): void; close(): void }

declare global {
  interface HTMLElement { __zoom?: ZoomHandle }
}

function open(opener: HTMLElement) {
  const source = opener.querySelector<SVGSVGElement | HTMLImageElement>("svg, img");
  if (!source || document.querySelector(".zoom")) return;
  const picture = source.cloneNode(true) as SVGSVGElement | HTMLImageElement;
  picture.removeAttribute("style");
  picture.removeAttribute("width");
  picture.removeAttribute("height");
  picture.removeAttribute("loading");
  // The picture's own shape: an SVG's viewBox, an image's pixels, else what is on the page.
  const box = source.getBoundingClientRect();
  const vb = source instanceof SVGSVGElement ? source.viewBox.baseVal : undefined;
  const ratio = vb && vb.width && vb.height ? vb.width / vb.height
    : source instanceof HTMLImageElement && source.naturalWidth ? source.naturalWidth / source.naturalHeight
    : box.width / Math.max(1, box.height);

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement) => { const e = document.createElement(tag); e.className = cls; parent?.append(e); return e; };
  const overlay = el("div", "zoom");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", WORDS.title);
  const bar = el("div", "zoom-bar", overlay);
  const button = (label: string, text: string) => { const b = el("button", "zoom-btn", bar); b.type = "button"; b.textContent = text; b.setAttribute("aria-label", label); b.title = label; return b; };
  const outBtn = button(WORDS.zoomOut, "−");
  const inBtn = button(WORDS.zoomIn, "+");
  const resetBtn = button(WORDS.reset, WORDS.reset);
  const closeBtn = button(WORDS.close, WORDS.close);
  const stage = el("div", "zoom-stage", overlay);
  const content = el("div", "zoom-content", stage);
  content.append(picture);

  // The fitted size, and the view: a scale of it and where its corner is.
  let fit = { w: 0, h: 0 };
  let v: View = { s: 1, x: 0, y: 0 };
  const paint = () => {
    content.style.width = `${fit.w * v.s}px`;
    content.style.height = `${fit.h * v.s}px`;
    content.style.transform = `translate(${v.x}px, ${v.y}px)`;
  };
  const measure = () => {
    const W = stage.clientWidth, H = stage.clientHeight, pad = Math.min(24, W * 0.04);
    const w = Math.min(W - 2 * pad, (H - 2 * pad) * ratio);
    fit = { w, h: w / ratio };
  };
  const reset = () => {
    measure();
    v = { s: 1, x: (stage.clientWidth - fit.w) / 2, y: (stage.clientHeight - fit.h) / 2 };
    paint();
  };
  // Zoom by a factor, keeping the point (px, py) of the stage where it is.
  const zoomAt = (f: number, px: number, py: number) => {
    const s = Math.min(MAX, Math.max(MIN, v.s * f));
    const k = s / v.s;
    v = { s, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    paint();
  };
  const zoomBy = (f: number) => zoomAt(f, stage.clientWidth / 2, stage.clientHeight / 2);
  const at = (e: { clientX: number; clientY: number }) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const p = at(e);
    // A trackpad pinch arrives as a wheel with the control key, in finer steps.
    zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0018)), p.x, p.y);
  }, { passive: false });

  // Pointers: one moves the picture, two zoom it about the point between them.
  const down = new Map<number, { x: number; y: number }>();
  let moved = 0, lastTap = { t: 0, x: 0, y: 0 };
  stage.addEventListener("pointerdown", (e) => {
    stage.setPointerCapture(e.pointerId);
    down.set(e.pointerId, at(e));
    if (down.size === 1) moved = 0;
    stage.classList.add("is-dragging");
  });
  stage.addEventListener("pointermove", (e) => {
    const before = down.get(e.pointerId);
    if (!before) return;
    const now = at(e);
    if (down.size === 1) {
      v.x += now.x - before.x; v.y += now.y - before.y;
      moved += Math.abs(now.x - before.x) + Math.abs(now.y - before.y);
      down.set(e.pointerId, now);
      paint();
      return;
    }
    const [a, b] = [...down.entries()].map(([id, p]) => (id === e.pointerId ? { was: p, is: now } : { was: p, is: p }));
    const dist = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y) || 1;
    const midWas = { x: (a.was.x + b.was.x) / 2, y: (a.was.y + b.was.y) / 2 }, midIs = { x: (a.is.x + b.is.x) / 2, y: (a.is.y + b.is.y) / 2 };
    v.x += midIs.x - midWas.x; v.y += midIs.y - midWas.y;
    moved += 10;
    down.set(e.pointerId, now);
    zoomAt(dist(a.is, b.is) / dist(a.was, b.was), midIs.x, midIs.y);
  });
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    if (!down.size) stage.classList.remove("is-dragging");
    // A second tap soon after the first, in the same place: back to the fitted size.
    if (e.type === "pointerup" && e.pointerType !== "mouse" && moved < 8 && !down.size) {
      const p = at(e), t = performance.now();
      if (t - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) { reset(); lastTap.t = 0; } else lastTap = { t, ...p };
    }
  };
  stage.addEventListener("pointerup", up);
  stage.addEventListener("pointercancel", up);
  stage.addEventListener("dblclick", reset);

  const close = () => {
    removeEventListener("keydown", keys, true);
    removeEventListener("resize", reset);
    overlay.remove();
    document.documentElement.classList.remove("zoom-on");
    delete opener.__zoom;
    opener.focus({ preventScroll: true });
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "+" || e.key === "=") zoomBy(1.4);
    else if (e.key === "-") zoomBy(1 / 1.4);
    else if (e.key === "0") reset();
    else if (e.key === "Tab") {
      // Focus stays among the overlay's buttons while it is open.
      const order = [outBtn, inBtn, resetBtn, closeBtn];
      const i = order.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      order[(i + (e.shiftKey ? order.length - 1 : 1)) % order.length].focus();
    }
  };
  inBtn.addEventListener("click", () => zoomBy(1.4));
  outBtn.addEventListener("click", () => zoomBy(1 / 1.4));
  resetBtn.addEventListener("click", reset);
  closeBtn.addEventListener("click", close);
  addEventListener("keydown", keys, true);
  addEventListener("resize", reset);

  document.documentElement.classList.add("zoom-on");
  document.body.append(overlay);
  reset();
  closeBtn.focus();
  // For the checks (tools/sweep.ts) and for debugging.
  opener.__zoom = { view: () => ({ ...v, ...fit }), zoomBy, reset, close };
}

export function mountZoom() {
  for (const opener of document.querySelectorAll<HTMLElement>(".note-fig-open")) opener.addEventListener("click", () => open(opener));
}
