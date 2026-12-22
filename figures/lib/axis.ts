// Axes with gridlines and a titled quantity. Tick labels are written in data
// units and thinned so they never collide at phone width.

import { drawingWidth, el, g, labelWidth, text } from "./svg.ts";
import { C, TYPE } from "./theme.ts";
import type { Scale } from "./scale.ts";
import { tick as fmtTick } from "./format.ts";

export interface AxisOpts {
  scale: Scale;
  orient: "bottom" | "left";
  at: number; // y of a bottom axis, x of a left axis
  span?: [number, number]; // gridline extent across the plot (y range for bottom, x range for left)
  title?: string;
  count?: number;
  format?(v: number): string;
  grid?: boolean;
  ticks?: number[];
}

// Horizontal layout of a left axis, in pixels leftward from the axis line:
// tick labels end TICK_GAP from it, and a rotated title's baseline sits past
// the widest label by TITLE_GAP plus the title's descent. The title's
// ascenders then reach TITLE_ASCENT beyond its baseline. A title sits TITLE_MIN
// out, so plots whose tick labels are short share one layout; it sits closer
// only where that would put it outside a drawing with a narrower margin.
const TICK_GAP = 7;
const TITLE_GAP = 4;
const TITLE_DESCENT = 3;
export const TITLE_ASCENT = 12;
export const TITLE_MIN = 34;

// Estimated width of a tick label at TYPE.small. Tick labels use tabular
// figures, and this estimate is per character, never the average of labelWidth: digits
// and minus signs take about 0.65 em, a percent sign about 1 em, a point,
// comma, or space about 0.28 em, and other characters about 0.6 em.
export function tickWidth(s: string): number {
  let em = 0;
  for (const ch of s) {
    if (/[0-9−+-]/.test(ch)) em += 0.65;
    else if (ch === "%") em += 1;
    else if (ch === "." || ch === "," || ch === " ") em += 0.28;
    else em += 0.6;
  }
  return em * TYPE.small;
}

type TickOpts = Pick<AxisOpts, "scale" | "count" | "ticks" | "format">;

function tickValues(o: TickOpts): number[] {
  return o.ticks ?? o.scale.ticks(o.count ?? 5);
}

function formatter(o: TickOpts, ticks: number[]): (v: number) => string {
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  return o.format ?? ((v: number) => (o.scale.kind === "log" ? String(v) : fmtTick(v, step)));
}

// The left-axis ticks that get a label: neighbors at least 16 px apart.
function labeledLeft(o: TickOpts, ticks: number[]): number[] {
  const out: number[] = [];
  let last = Infinity;
  for (const v of ticks) {
    const y = o.scale(v);
    if (Math.abs(last - y) >= 16) { out.push(v); last = y; }
  }
  return out;
}

// Distance from a left axis line to the baseline of its rotated title, far
// enough that the title clears the widest tick label the axis draws. `at` is
// the axis line's own distance from the drawing's left edge.
export function yTitleOffset(o: TickOpts, at = Infinity): number {
  const ticks = tickValues(o);
  const fmt = formatter(o, ticks);
  const w = Math.max(0, ...labeledLeft(o, ticks).map((v) => tickWidth(fmt(v))));
  return Math.max(Math.min(TITLE_MIN, at - TITLE_ASCENT), TICK_GAP + w + TITLE_GAP + TITLE_DESCENT);
}

// The left margin that keeps a left axis's rotated title, ascenders included,
// inside the figure: at least `min`, wider when the tick labels push the title out.
export function titledLeft(o: TickOpts, min: number): number {
  return Math.max(min, Math.ceil(yTitleOffset(o) + TITLE_ASCENT));
}

// The bottom-axis ticks that get a label: neighbors at least 36 px apart.
function labeledBottom(o: TickOpts, ticks: number[]): number[] {
  const out: number[] = [];
  let last = -Infinity;
  for (const v of ticks) {
    const x = o.scale(v);
    if (x - last >= 36) { out.push(v); last = x; }
  }
  return out;
}

// How far a bottom tick label centered at x passes the right edge of a drawing
// `w` wide. The estimate of a label is a little generous, so up to 2 px is none:
// a layout in which every label fits does not move.
function pastRight(x: number, label: string, w: number): number {
  const over = x + tickWidth(label) / 2 - w;
  return over > 2 ? over : 0;
}

// The right edge of a plot in a drawing `w` wide: `max`, or as far left of it
// as the bottom axis's last tick label needs to stay inside the drawing.
// `scaleTo` is the axis's scale for a given right edge; `o` is what axis() gets.
export function labeledRight(o: Omit<TickOpts, "scale">, scaleTo: (right: number) => Scale, w: number, max: number): number {
  let right = max;
  for (let i = 0; i < 6; i++) {
    const t = { ...o, scale: scaleTo(right) };
    const ticks = tickValues(t);
    const v = labeledBottom(t, ticks).at(-1);
    if (v === undefined) return max;
    const over = pastRight(t.scale(v), formatter(t, ticks)(v), w);
    if (!over) break;
    right = Math.floor(right - over - 1);
  }
  return right;
}

export function axis(o: AxisOpts): string {
  const ticks = tickValues(o);
  const fmt = formatter(o, ticks);
  const parts: string[] = [];
  const [r0, r1] = o.scale.range;
  if (o.orient === "bottom") {
    parts.push(el("line", { x1: Math.min(r0, r1), x2: Math.max(r0, r1), y1: o.at, y2: o.at, stroke: C.rule, "stroke-width": 1 }));
    const labeled = new Set(labeledBottom(o, ticks));
    for (const v of ticks) {
      const x = o.scale(v);
      if (o.grid !== false && o.span) parts.push(el("line", { x1: x, x2: x, y1: o.span[0], y2: o.span[1], stroke: C.grid, "stroke-width": 1 }));
      parts.push(el("line", { x1: x, x2: x, y1: o.at, y2: o.at + 4, stroke: C.rule }));
      if (!labeled.has(v)) continue;
      // A label that would leave the drawing on the right moves in by as much.
      const label = fmt(v);
      parts.push(text(x - pastRight(x, label, drawingWidth()), o.at + 16, label, { "text-anchor": "middle", class: "fig-t-num fig-t-muted", "font-size": TYPE.small }));
    }
    // The title is centered under the axis; one that would pass the right edge
    // from there moves left, at most to the middle of the drawing.
    if (o.title) parts.push(text(Math.min((r0 + r1) / 2, Math.max(drawingWidth() - labelWidth(o.title) / 2, drawingWidth() / 2)), o.at + 32, o.title, { "text-anchor": "middle", class: "fig-t-muted", "font-size": TYPE.body }));
  } else {
    parts.push(el("line", { y1: Math.min(r0, r1), y2: Math.max(r0, r1), x1: o.at, x2: o.at, stroke: C.rule, "stroke-width": 1 }));
    const labeled = new Set(labeledLeft(o, ticks));
    for (const v of ticks) {
      const y = o.scale(v);
      if (o.grid !== false && o.span) parts.push(el("line", { y1: y, y2: y, x1: o.span[0], x2: o.span[1], stroke: C.grid, "stroke-width": 1 }));
      parts.push(el("line", { y1: y, y2: y, x1: o.at - 4, x2: o.at, stroke: C.rule }));
      if (labeled.has(v)) parts.push(text(o.at - TICK_GAP, y + 4, fmt(v), { "text-anchor": "end", class: "fig-t-num fig-t-muted", "font-size": TYPE.small }));
    }
    if (o.title) {
      const cy = (r0 + r1) / 2;
      parts.push(text(0, 0, o.title, { "text-anchor": "middle", class: "fig-t-muted", "font-size": TYPE.body, transform: `translate(${o.at - yTitleOffset(o, o.at)},${cy}) rotate(-90)` }));
    }
  }
  return g({ class: "fig-axis" }, ...parts);
}
