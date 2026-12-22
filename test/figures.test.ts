// What figures draw with: numbers as a reader sees them, the estimates that
// lay out labels, the plot frame, the legend, and the normal distribution.

import { test } from "node:test";
import assert from "node:assert/strict";
import { pctSig, sig, sup } from "../figures/lib/format.ts";
import { axis, tickWidth, TITLE_ASCENT, yTitleOffset } from "../figures/lib/axis.ts";
import { frame, frameAxes, legend, type FrameOpts, type Swatch } from "../figures/lib/plot.ts";
import { linear } from "../figures/lib/scale.ts";
import { erf, Phi } from "../figures/lib/stats.ts";
import { drawingWidth, labelWidth, within, wrapText } from "../figures/lib/svg.ts";
import { renderStatic, STATIC_WIDTHS } from "../figures/static.ts";
import { rangeText } from "../figures/runtime/controls.ts";
import type { AnyFigure, RangeParam } from "../figures/types.ts";

test("a number to a few figures: real superscripts, commas from 10,000 up", () => {
  assert.equal(sup(-12), "⁻¹²");
  for (const [v, n, want] of [
    [0, 3, "0"], [0.25, 3, "0.25"], [2, 3, "2"], [1234, 3, "1230"], [9999, 4, "9999"], [-0.5, 3, "−0.5"],
    [10000, 3, "10,000"], [50123, 3, "50,100"], [12345.678, 8, "12,345.678"], [-20000, 3, "−20,000"],
    [1e5, 3, "1×10⁵"], [123456, 3, "1.23×10⁵"], [5.76e23, 3, "5.76×10²³"],
    [1e-4, 3, "1×10⁻⁴"], [4.5e-4, 2, "4.5×10⁻⁴"], [-1.3e-15, 2, "−1.3×10⁻¹⁵"], [1e-12, 3, "1×10⁻¹²"],
    // What a value is rounded to decides how it is written.
    [99999, 3, "1×10⁵"], [9999.6, 3, "10,000"], [0.00099999, 3, "0.001"],
  ] as Array<[number, number, string]>) assert.equal(sig(v, n), want, `${v} to ${n}`);
  assert.equal(sig(Infinity), "Infinity");
  assert.equal(pctSig(0.00213), "0.213%");
  assert.equal(pctSig(1e-6), "1×10⁻⁴%");
});

test("a slider writes its value the same way in both languages", () => {
  const spec: RangeParam = { kind: "range", label: { en: "rate", zh: "比率" }, min: 1e-6, max: 1e6, default: 1, scale: "log" };
  for (const lang of ["en", "zh"] as const) {
    assert.equal(rangeText(spec, 1e-4, lang), "1×10⁻⁴");
    assert.equal(rangeText(spec, 10000, lang), "10,000");
  }
  const unit = { ...spec, unit: { en: "steps", zh: "步" } };
  assert.equal(rangeText(unit, 20000, "en"), "20,000 steps");
  assert.equal(rangeText(unit, 20000, "zh"), "20,000 步");
});

test("a label of digits or capitals is as wide as it is drawn; running text keeps its average", () => {
  // Measured at 12 px in San Francisco, tabular digits, in pixels.
  for (const [s, drawn] of [["2026", 30.2], ["10,000", 41.4], ["100%", 33.8], ["SAT", 22.3], ["GPQA", 33.5]] as const) {
    assert.ok(labelWidth(s) >= drawn - 1, `${s}: ${labelWidth(s)} for ${drawn}`);
    assert.ok(labelWidth(s) <= drawn * 1.12, `${s}: ${labelWidth(s)} for ${drawn}`);
  }
  const running = "share of episodes in which the reward was hacked";
  assert.equal(labelWidth(running), running.length * 6.3);
  assert.equal(labelWidth("监控器"), 36);
  // The caller's own unit applies to both estimates.
  assert.equal(labelWidth("监控", 1, 2), 4);
  assert.ok(Math.abs(labelWidth("2026", 1, 2) - labelWidth("2026") / 6.3) < 1e-9);
});

test("no line of Chinese begins with a closing mark or ends with an opening one", () => {
  const texts = [
    "监控器的召回率（按 1,000 次运行计算）为 95%，误报率“很低”；《报告》说：仍有 3 次漏报、2 次误报。",
    "代谢率（零力矩行走时的 %），以及峰值时刻（步态周期的 %）。",
    "时间 T 内至少一次的概率 P(下一次为正面) 是 0.77 ，见图 （ 左 ）。",
    "……真的吗？！是的。",
  ];
  for (const s of texts) for (let w = 30; w <= 420; w += 6) {
    const lines = wrapText(s, w);
    assert.equal(lines.join("").replace(/ /g, ""), s.replace(/ /g, ""), "nothing lost or added");
    lines.forEach((l, i) => {
      if (i > 0) assert.doesNotMatch(l, /^[，。、；：！？）》”’…%)]/, `${w}: ${lines.join(" | ")}`);
      if (i < lines.length - 1) assert.doesNotMatch(l, /[（《“‘(]$/, `${w}: ${lines.join(" | ")}`);
    });
  }
  // A no-break space does what it says beside Chinese too.
  for (let w = 30; w <= 120; w += 6) for (const l of wrapText("一共花了 100\u00a0万美元", w)) assert.doesNotMatch(l, /^\u00a0|\u00a0$|^万/);
});

test("English breaks at its spaces only, and a line of digits is not overfilled", () => {
  assert.deepEqual(wrapText("say “yes” now", 40), ["say", "“yes”", "now"]);
  assert.deepEqual(wrapText("wait … then", 26), ["wait", "…", "then"]);
  // Drawn at 11 px it is 59 px wide; the average of running text would give 52.
  assert.deepEqual(wrapText("2026 2027", 57), ["2026", "2027"]);
  assert.deepEqual(wrapText("2026 2027", 61), ["2026 2027"]);
});

// The x at which each entry of a legend starts and ends, by row.
const extents = (svg: string) => [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]*)</g)]
  .map((m) => ({ row: Number(m[2]), from: Number(m[1]) - 24, to: Number(m[1]) + (labelWidth(m[3]) * 11) / 12 }));

test("a legend wraps at x + w, and at the drawing's edge when the engine renders the figure", () => {
  const items: Swatch[] = ["true reward", "proxy reward", "gold reward", "held-out reward"].map((label) => ({ kind: "line", color: "red", label }));
  // Given its own width, it wraps there with or without the edge.
  const own = legend(40, 14, 330 - 40, items);
  assert.ok(extents(own.svg).every((e) => e.to <= 330));
  assert.deepEqual(within(330, () => legend(40, 14, 330 - 40, items)), own);
  // Given the width counted from the drawing's left edge, it ran out by up to x.
  const wrong = () => legend(120, 14, 430, items);
  assert.ok(extents(wrong().svg).some((e) => e.to > 430));
  assert.ok(extents(within(430, wrong).svg).every((e) => e.to <= 430));
  assert.equal(within(430, wrong).height, 36);
  // The width is known only while a figure is drawn, also after one that fails.
  assert.throws(() => within(100, () => { assert.equal(drawingWidth(), 100); throw new Error("x"); }));
  assert.equal(drawingWidth(), Infinity);
  const seen: number[] = [];
  const fig = { name: "probe", params: {}, render: (s: { w: number }) => { seen.push(s.w, drawingWidth()); return ""; } } as unknown as AnyFigure;
  renderStatic(fig, {}, "en", "p");
  assert.deepEqual(seen, [STATIC_WIDTHS.wide, STATIC_WIDTHS.wide, STATIC_WIDTHS.narrow, STATIC_WIDTHS.narrow]);
});

test("each kind of legend entry has its mark; a diamond is one", () => {
  const mark = (kind: Swatch["kind"]) => legend(8, 14, 300, [{ kind, color: "red", label: "a" }]).svg.replace(/<text.*/, "");
  assert.match(mark("diamond"), /<path d="M17,8.2L21.8,13L17,17.8L12.2,13Z" style="fill:red;"\/>/);
  const marks = (["line", "dash", "band", "dot", "ring", "diamond"] as const).map(mark);
  assert.equal(new Set(marks).size, 6);
  assert.match(mark("dash"), /stroke-dasharray="4 3"/);
});

// Where an axis's texts are: the y title's outer edge, and the last bottom label's right end.
const titleEdge = (svg: string) => Number(/translate\(([-\d.]+),/.exec(svg)![1]) - TITLE_ASCENT;
const bottomLabels = (svg: string, y: number) => [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*fig-t-num[^>]*>([^<]*)</g)]
  .filter((m) => Number(m[2]) === y).map((m) => ({ x: Number(m[1]), end: Number(m[1]) + tickWidth(m[3]) / 2, label: m[3] }));

test("a frame holds its y title and its last x label on a phone; one that fits keeps its place", () => {
  const o: FrameOpts = { w: 330, top: 10, height: 180, yDomain: [0, 1], yTitle: "share", xTitle: "steps" };
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  for (const w of [330, 348, 660]) for (const yFormat of [undefined, pct, (v: number) => v.toFixed(3)]) {
    const f = frame({ ...o, w, yFormat });
    assert.ok(titleEdge(frameAxes(f, { ...o, yFormat })) >= 0, `${w}`);
  }
  // Wide, or without a title, nothing moved: 52 and 34 on the left, 10 on the right.
  assert.equal(frame({ ...o, w: 660 }).left, 52);
  assert.equal(frame({ ...o, yTitle: undefined }).left, 34);
  for (const xDomain of [undefined, [0, 1], [0, 100], [1, 50]] as Array<[number, number] | undefined>) assert.equal(frame({ ...o, xDomain }).right, 320);
  // A wide last label takes the room it needs, by the format the axis will use.
  for (const w of [330, 660]) for (const [xDomain, xFormat] of [[[0, 6000], undefined], [[0, 1], pct], [[0, 100000], (v: number) => v.toLocaleString("en-US")]] as Array<[[number, number], ((v: number) => string) | undefined]>) {
    const f = frame({ ...o, w, xDomain, xFormat });
    assert.ok(f.right < w - 10);
    const last = bottomLabels(frameAxes(f, { xFormat }), f.bottom + 16).at(-1)!;
    assert.ok(last.end <= w, `${last.label} ends at ${last.end} in ${w}`);
    assert.equal(last.x, Math.round(f.x(f.x.ticks(w < 480 ? 4 : 5).at(-1)!) * 10) / 10, "under its tick");
  }
  // A figure that sets the edges, or draws no x labels, decides for itself.
  assert.equal(frame({ ...o, xDomain: [0, 6000], right: 322, left: 40 }).right, 322);
  assert.equal(frame({ ...o, xDomain: [0, 6000], xTicks: false }).right, 320);
});

test("an axis with margins of its own keeps its texts inside the drawing", () => {
  // A hand-set margin of 40 with one-digit labels: the title moves in, clear of the labels.
  const y = { scale: linear([0, 4], [200, 20]), orient: "left", at: 40, title: "feature 2" } as const;
  assert.ok(titleEdge(axis(y)) >= 0);
  assert.equal(yTitleOffset(y), 34, "the usual distance, where the margin allows it");
  assert.ok(titleEdge(axis({ ...y, at: 52 })) === 52 - 34 - TITLE_ASCENT);
  // The last label and a long title, at the right edge of a drawing 330 wide.
  const title = "optimization pressure on the monitored score (log scale)";
  const x = { scale: linear([0, 1], [40, 320]), orient: "bottom", at: 200, title, format: (v: number) => `${Math.round(v * 100)}%` } as const;
  const inside = within(330, () => axis(x)), free = axis(x);
  assert.equal(bottomLabels(free, 216).at(-1)!.x, 320);
  assert.ok(bottomLabels(inside, 216).at(-1)!.end <= 330.1); // positions are written to 0.1 px
  assert.deepEqual(bottomLabels(inside, 216).slice(0, -1), bottomLabels(free, 216).slice(0, -1));
  const titleX = (s: string) => Number(/<text x="([\d.]+)" y="232"/.exec(s)![1]);
  assert.equal(titleX(free), 180);
  assert.ok(titleX(inside) < 180 && titleX(inside) >= 165);
  assert.equal(titleX(within(330, () => axis({ ...x, title: "steps" }))), 180);
});

test("the normal distribution keeps its relative accuracy far into the lower tail", () => {
  // Reference values: 0.5 erfc(-z / sqrt 2) in double precision.
  const ref: Array<[number, number]> = [
    [0.5, 0.691462461274013], [-1, 0.15865525393145705], [-3, 0.0013498980316300957], [-5, 2.866515718791945e-7],
    [-8.3, 5.2055697448902885e-17], [-10, 7.619853024160593e-24], [-20, 2.7536241186063314e-89],
    [-30, 4.9067139271487634e-198], [-37, 5.725571222525138e-300],
  ];
  for (const [z, p] of ref) assert.ok(Math.abs(Phi(z) / p - 1) < 1.5e-7, `Phi(${z}) = ${Phi(z)}`);
  for (let z = -37, last = 0; z <= 4; z += 0.01) { assert.ok(Phi(z) > last, `increasing at ${z}`); last = Phi(z); }
  assert.ok(Math.abs(Phi(1.2) + Phi(-1.2) - 1) < 1e-15);
  assert.ok(Math.abs(erf(1) - 0.8427007929497149) < 1.2e-7);
  assert.equal(erf(-1), -erf(1));
});
