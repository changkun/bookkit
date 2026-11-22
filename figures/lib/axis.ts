// Axes with gridlines and a titled quantity. Tick labels are written in data
// units and thinned so they never collide at phone width.

import { el, g, text } from "./svg.ts";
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
// ascenders then reach TITLE_ASCENT beyond its baseline. No title sits closer
// than TITLE_MIN, so plots whose tick labels are short keep their layout.
const TICK_GAP = 7;
const TITLE_GAP = 4;
const TITLE_DESCENT = 3;
export const TITLE_ASCENT = 12;
export const TITLE_MIN = 34;

// Estimated width of a tick label at TYPE.small. Tick labels use tabular
// figures, which are wider than the average letter labelWidth assumes: digits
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
// enough that the title clears the widest tick label the axis draws.
export function yTitleOffset(o: TickOpts): number {
  const ticks = tickValues(o);
  const fmt = formatter(o, ticks);
  const w = Math.max(0, ...labeledLeft(o, ticks).map((v) => tickWidth(fmt(v))));
  return Math.max(TITLE_MIN, TICK_GAP + w + TITLE_GAP + TITLE_DESCENT);
}

// The left margin that keeps a left axis's rotated title, ascenders included,
// inside the figure: at least `min`, wider when the tick labels push the title out.
export function titledLeft(o: TickOpts, min: number): number {
  return Math.max(min, Math.ceil(yTitleOffset(o) + TITLE_ASCENT));
}

export function axis(o: AxisOpts): string {
  const ticks = tickValues(o);
  const fmt = formatter(o, ticks);
  const parts: string[] = [];
  const [r0, r1] = o.scale.range;
  if (o.orient === "bottom") {
    parts.push(el("line", { x1: Math.min(r0, r1), x2: Math.max(r0, r1), y1: o.at, y2: o.at, stroke: C.rule, "stroke-width": 1 }));
    // Thin labels so neighbours are at least ~36 px apart.
    const px = ticks.map((v) => o.scale(v));
    const minGap = 36;
    let last = -Infinity;
    ticks.forEach((v, i) => {
      const x = px[i];
      if (o.grid !== false && o.span) parts.push(el("line", { x1: x, x2: x, y1: o.span[0], y2: o.span[1], stroke: C.grid, "stroke-width": 1 }));
      parts.push(el("line", { x1: x, x2: x, y1: o.at, y2: o.at + 4, stroke: C.rule }));
      if (x - last >= minGap) {
        parts.push(text(x, o.at + 16, fmt(v), { "text-anchor": "middle", class: "fig-t-num fig-t-muted", "font-size": TYPE.small }));
        last = x;
      }
    });
    if (o.title) parts.push(text((r0 + r1) / 2, o.at + 32, o.title, { "text-anchor": "middle", class: "fig-t-muted", "font-size": TYPE.body }));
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
      parts.push(text(0, 0, o.title, { "text-anchor": "middle", class: "fig-t-muted", "font-size": TYPE.body, transform: `translate(${o.at - yTitleOffset(o)},${cy}) rotate(-90)` }));
    }
  }
  return g({ class: "fig-axis" }, ...parts);
}
