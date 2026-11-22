// Labelled rows over one bottom axis: the layout of figures that compare a few
// named measurements on a shared scale (sch-compliance-gap, ags-attacker-second
// and du-trial-interval drew it by hand). Wide: each row's name sits in a left
// gutter, right-aligned, with an optional note in a right gutter. Narrow (a
// column under ROWS_NARROW px): the name, and the note after a middle dot, go
// on their own line above the row's marks, and the marks use the full width.

import { el, text, wrapText } from "./svg.ts";
import { C, TYPE } from "./theme.ts";

export const ROWS_NARROW = 480;

export interface RowsOpts {
  w: number;
  // Top of the first row's band.
  top: number;
  // Number of rows.
  n: number;
  // Wide layout: width of the left gutter for names, and of the right gutter
  // for notes (22 leaves room for the last tick label only).
  gutter?: number;
  noteGutter?: number;
  // Row heights, wide and narrow; a narrow row holds its name line too.
  rowH?: number;
  narrowRowH?: number;
}

export interface Rows {
  narrow: boolean;
  // Horizontal extent of the marks, for the axis scale.
  left: number;
  right: number;
  top: number;
  // Bottom of the last row's band, where the axis goes.
  bottom: number;
  rowH: number;
  // Vertical position of row i's marks.
  cy(i: number): number;
  // Row i's name (and note); strong for the selected row, muted otherwise.
  label(i: number, name: string, o?: { note?: string; strong?: boolean }): string;
  // A panel behind row i, for the selected row.
  highlight(i: number): string;
  // A dashed rule under row `after`, between groups of rows.
  rule(after: number): string;
}

export function rows(o: RowsOpts): Rows {
  const narrow = o.w < ROWS_NARROW;
  const left = narrow ? 14 : (o.gutter ?? 176);
  const right = o.w - (narrow ? 18 : (o.noteGutter ?? 22));
  const rowH = narrow ? (o.narrowRowH ?? 40) : (o.rowH ?? 30);
  const cy = (i: number) => o.top + i * rowH + (narrow ? rowH - 12 : rowH / 2);
  const inset = narrow ? 4 : 6;
  return {
    narrow, left, right, top: o.top, bottom: o.top + o.n * rowH, rowH, cy,
    label(i, name, lo = {}) {
      const y = cy(i);
      const cls = lo.strong ? "fig-t-strong" : "fig-t-muted";
      if (narrow) return text(left, y - 13, lo.note ? `${name} · ${lo.note}` : name, { "font-size": TYPE.small, class: cls });
      return text(left - 12, y + 4, name, { "font-size": TYPE.body, "text-anchor": "end", class: cls })
        + (lo.note ? text(right + 10, y + 4, lo.note, { "font-size": TYPE.small, class: `fig-t-num ${cls}` }) : "");
    },
    highlight(i) {
      return el("rect", { x: inset, y: o.top + i * rowH + 1, width: o.w - 2 * inset, height: rowH - 2, rx: 4, fill: C.panel });
    },
    rule(after) {
      const y = o.top + (after + 1) * rowH;
      return el("line", { x1: inset, x2: o.w - inset, y1: y, y2: y, stroke: C.rule, "stroke-width": 1, "stroke-dasharray": "2 3" });
    },
  };
}

// A figure's readout under its plot: wrapped small muted lines from y down.
// Returns the markup and the y at which the figure should end.
export function readout(s: string, w: number, y: number): { svg: string; end: number } {
  const lines = wrapText(s, w - 16, TYPE.small);
  return {
    svg: lines.map((ln, i) => text(8, y + i * 16, ln, { "font-size": TYPE.small, class: "fig-t-num fig-t-muted" })).join(""),
    end: y + (lines.length - 1) * 16 + 8,
  };
}
