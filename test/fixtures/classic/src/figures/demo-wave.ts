// The engine's test figure: a sine wave whose frequency the reader sets. It
// is a figure module like any book's (the contract is figures/types.ts), kept
// here so the engine's tests have one to render.

import { defineFigure, type State } from "bookkit/figures/types.ts";
import { el, g, svg } from "bookkit/figures/lib/svg.ts";
import { C } from "bookkit/figures/lib/theme.ts";
import { clip, curve, frame, frameAxes } from "bookkit/figures/lib/plot.ts";
import { fixed, tpl } from "bookkit/figures/lib/format.ts";

const labels = {
  en: { x: "time", y: "height", describe: "A wave that completes {n} cycles between 0 and 1." },
  zh: { x: "时间", y: "高度", describe: "在 0 到 1 之间完成 {n} 个周期的波。" },
};

const params = {
  freq: { kind: "range", label: { en: "Cycles", zh: "周期数" }, min: 0.5, max: 4, default: 2, step: 0.5 },
} as const;

type P = { freq: number };

const XS = Array.from({ length: 101 }, (_, i) => i / 100);

function describe(st: State<P>): string {
  return tpl((labels[st.lang ?? "en"] ?? labels.en).describe, { n: fixed(st.p.freq, 1) });
}

function render(st: State<P>): string {
  const L = labels[st.lang ?? "en"] ?? labels.en;
  const f = frame({ w: st.w, top: 12, height: 180, yDomain: [-1, 1], xDomain: [0, 1], yTitle: L.y, xTitle: L.x });
  const cid = `${st.uid}-clip`;
  return svg(st.w, f.bottom + 44, describe(st),
    el("defs", {}, clip(f, cid)),
    frameAxes(f, { xTitle: L.x, yTitle: L.y }),
    g({ "clip-path": `url(#${cid})` }, curve(f, XS, XS.map((x) => Math.sin(2 * Math.PI * st.p.freq * x)), { stroke: C.c1, "stroke-width": 2.2 })),
  );
}

export default defineFigure({
  name: "demo-wave",
  title: { en: "A sine wave with a frequency the reader sets", zh: "读者设定频率的正弦波" },
  labels,
  params,
  render,
  describe,
});
