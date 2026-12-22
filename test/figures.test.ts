// What figures draw with: numbers as a reader sees them, the estimates that
// lay out labels, the plot frame, the legend, and the normal distribution.

import { test } from "node:test";
import assert from "node:assert/strict";
import { pctSig, sig, sup } from "../figures/lib/format.ts";
import { legend, type Swatch } from "../figures/lib/plot.ts";
import { labelWidth, wrapText } from "../figures/lib/svg.ts";
import { rangeText } from "../figures/runtime/controls.ts";
import type { RangeParam } from "../figures/types.ts";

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

test("each kind of legend entry has its mark; a diamond is one", () => {
  const mark = (kind: Swatch["kind"]) => legend(8, 14, 300, [{ kind, color: "red", label: "a" }]).svg.replace(/<text.*/, "");
  assert.match(mark("diamond"), /<path d="M17,8.2L21.8,13L17,17.8L12.2,13Z" style="fill:red;"\/>/);
  const marks = (["line", "dash", "band", "dot", "ring", "diamond"] as const).map(mark);
  assert.equal(new Set(marks).size, 6);
  assert.match(mark("dash"), /stroke-dasharray="4 3"/);
});
