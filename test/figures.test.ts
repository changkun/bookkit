// What figures draw with: numbers as a reader sees them, the estimates that
// lay out labels, the plot frame, the legend, and the normal distribution.

import { test } from "node:test";
import assert from "node:assert/strict";
import { pctSig, sig, sup } from "../figures/lib/format.ts";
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

test("a line of digits is not overfilled", () => {
  // Drawn at 11 px it is 59 px wide; the average of running text would give 52.
  assert.deepEqual(wrapText("2026 2027", 57), ["2026", "2027"]);
  assert.deepEqual(wrapText("2026 2027", 61), ["2026 2027"]);
});
