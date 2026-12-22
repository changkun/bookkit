// A one-dimensional function plot frame shared by the GP and BO figures: the
// x domain [0, 1] on the bottom, a value axis on the left, and helpers to draw
// a curve, a credible band, observation dots, and a vertical marker. Keeping
// the frame in one place keeps the margins, colors, and roles identical in
// every chapter, so the reader learns the picture once.

import { bandPath, drawingWidth, el, g, labelWidth, linePath, text } from "./svg.ts";
import { C, TYPE } from "./theme.ts";
import { linear, type Scale } from "./scale.ts";
import { axis, labeledRight, TITLE_ASCENT, TITLE_MIN, yTitleOffset } from "./axis.ts";

export interface Frame {
  x: Scale;
  y: Scale;
  left: number;
  right: number;
  top: number;
  bottom: number;
  w: number;
}

export interface FrameOpts {
  w: number;
  top: number; // y of the plot's top edge within the SVG
  height: number; // plot height
  yDomain: [number, number];
  xDomain?: [number, number];
  xTitle?: string;
  yTitle?: string;
  xTicks?: boolean;
  yCount?: number; // y ticks requested, as passed to frameAxes (default 4)
  yFormat?: (v: number) => string; // y tick format, as passed to frameAxes, so the title clears wide labels
  xFormat?: (v: number) => string; // x tick format, as passed to frameAxes, so a wide last label stays inside
  left?: number; // plot edges within the SVG, for figures that place
  right?: number; // several panels side by side
}

// How many ticks frameAxes asks for on the bottom axis.
const xCount = (w: number) => (w < 480 ? 4 : 5);

export function frame(o: FrameOpts): Frame {
  const narrow = o.w < 480;
  const y = linear(o.yDomain, [o.top + o.height, o.top]);
  // A y title moves out past wide tick labels (lib/axis.ts), and the plot
  // moves right by the same amount so the title stays inside the figure. The
  // narrow margin is the least that holds a title.
  const extra = o.yTitle ? yTitleOffset({ scale: y, count: o.yCount ?? 4, format: o.yFormat }) - TITLE_MIN : 0;
  const left = o.left ?? (o.yTitle ? (narrow ? TITLE_MIN + TITLE_ASCENT : 52) + extra : 34);
  const xTo = (right: number) => linear(o.xDomain ?? [0, 1], [left, right]);
  // The default domain ends in "1.0", which fits the margin of 10.
  const right = o.right ?? (o.xDomain && o.xTicks !== false
    ? labeledRight({ count: xCount(o.w), format: o.xFormat }, xTo, o.w, o.w - 10)
    : o.w - 10);
  const x = xTo(right);
  return { x, y, left, right, top: o.top, bottom: o.top + o.height, w: o.w };
}

export function frameAxes(f: Frame, o: { xTitle?: string; yTitle?: string; xTicks?: boolean; yCount?: number; xFormat?: (v: number) => string; yFormat?: (v: number) => string }): string {
  return g({},
    axis({ scale: f.y, orient: "left", at: f.left, span: [f.left, f.right], title: o.yTitle, count: o.yCount ?? 4, format: o.yFormat }),
    o.xTicks === false
      ? el("line", { x1: f.left, x2: f.right, y1: f.bottom, y2: f.bottom, stroke: C.rule })
      : axis({ scale: f.x, orient: "bottom", at: f.bottom, span: [f.top, f.bottom], title: o.xTitle, count: xCount(f.w), format: o.xFormat }),
  );
}

// A clip path so curves and bands never spill over the axes.
export function clip(f: Frame, id: string): string {
  return el("clipPath", { id }, el("rect", { x: f.left, y: f.top - 2, width: f.right - f.left, height: f.bottom - f.top + 4 }));
}

export function curve(f: Frame, xs: number[], ys: number[], a: Record<string, string | number> = {}): string {
  return el("path", { d: linePath(xs.map((x, i) => [f.x(x), f.y(ys[i])])), fill: "none", stroke: C.system, "stroke-width": 2, "stroke-linejoin": "round", ...a });
}

export function band(f: Frame, xs: number[], lo: number[], hi: number[], fill: string = C.band): string {
  return el("path", { d: bandPath(xs.map((x, i) => [f.x(x), f.y(hi[i])]), xs.map((x, i) => [f.x(x), f.y(lo[i])])), fill, stroke: "none" });
}

export function dots(f: Frame, pts: Array<[number, number]>, a: { r?: number; fill?: string; hit?: (i: number) => string } = {}): string {
  return g({}, ...pts.map(([x, y], i) => el("circle", {
    cx: f.x(x), cy: f.y(y), r: a.r ?? 4.2, fill: a.fill ?? C.ink, stroke: C.paper, "stroke-width": 1.8,
    "data-fig-hit": a.hit?.(i),
  })));
}

export function vline(f: Frame, x: number, color: string, label?: string, dash = "4 3"): string {
  const px = f.x(x);
  return g({},
    el("line", { x1: px, x2: px, y1: f.top, y2: f.bottom, stroke: color, "stroke-width": 1.5, "stroke-dasharray": dash }),
    label ? text(px, f.top - 5, label, { "text-anchor": "middle", "font-size": TYPE.small, class: "fig-t-muted fig-t-halo" }) : "",
  );
}

// A transparent rectangle over the plot that receives pointer input and
// tells the client how to turn a pixel position into data coordinates.
export function hitArea(f: Frame, name = "plot"): string {
  const map = [f.x.range[0], f.x.range[1], f.x.domain[0], f.x.domain[1], f.y.range[0], f.y.range[1], f.y.domain[0], f.y.domain[1]].join(",");
  return el("rect", { x: f.left, y: f.top, width: f.right - f.left, height: f.bottom - f.top, fill: "transparent", "data-fig-hit": name, "data-fig-map": map });
}

// A row of legend entries: line, band, dot, or dashed swatches with labels.
// A line swatch can match a thin or faded series with `width` and `opacity`,
// and a series with its own dash pattern with `dash`.
// "ring" is a hollow dot, for a second set of the same marks, and "diamond" a
// third kind of point.
export type Swatch = { kind: "line" | "dash" | "band" | "dot" | "ring" | "diamond"; color: string; label: string; width?: number; opacity?: number; dash?: string };

// Entries run from x, on rows 18 px apart from y down, and wrap at x + w: `w`
// is the width of the legend itself, counted from x, not the x it ends at. A
// legend that starts at the plot's left edge in a drawing st.w wide therefore
// takes st.w - x, less any margin on the right. Entries never pass the right
// edge of the drawing, whatever `w` says, when the engine renders the figure.
export function legend(x: number, y: number, w: number, items: Swatch[]): { svg: string; height: number } {
  const parts: string[] = [];
  let cx = x, cy = y;
  const rowH = 18;
  const right = Math.min(x + w, drawingWidth());
  for (const it of items) {
    const tw = labelWidth(it.label) + 30;
    if (cx + tw > right && cx > x) { cx = x; cy += rowH; }
    parts.push(swatch(it, cx, cy), text(cx + 24, cy + 3, it.label, { "font-size": TYPE.small, class: "fig-t-muted" }));
    cx += tw;
  }
  return { svg: g({}, ...parts), height: cy - y + rowH };
}

// The mark of one entry, 18 px wide from cx, centered 1 px above cy.
function swatch(it: Swatch, cx: number, cy: number): string {
  const mx = cx + 9, my = cy - 1;
  switch (it.kind) {
    case "band": return el("rect", { x: cx, y: cy - 6, width: 18, height: 10, fill: it.color, rx: 2 });
    case "dot": return el("circle", { cx: mx, cy: my, r: 4, fill: it.color, stroke: C.paper, "stroke-width": 1.5 });
    case "ring": return el("circle", { cx: mx, cy: my, r: 3.6, fill: C.paper, stroke: it.color, "stroke-width": 1.8 });
    case "diamond": return el("path", { d: `${linePath([[mx, my - 4.8], [mx + 4.8, my], [mx, my + 4.8], [mx - 4.8, my]])}Z`, fill: it.color });
    default: return el("line", { x1: cx, x2: cx + 18, y1: my, y2: my, stroke: it.color, "stroke-width": it.width ?? 2, opacity: it.opacity, "stroke-dasharray": it.dash ?? (it.kind === "dash" ? "4 3" : undefined) });
  }
}
