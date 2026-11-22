// Theme tokens for figures. Each value is a CSS var() reference to a custom
// property defined in book.css under :root and redefined for the dark theme,
// so markup rendered at build time follows the reader's theme without script.
//
// Color by the job the color does:
//   ink, ink2, ink3   text and marks that are not data (primary, secondary, muted)
//   grid, rule        gridlines and axis baselines
//   paper, panel      the figure surface and a raised panel on it
//   c1..c8            categorical identity, assigned in this fixed order
//   good, warn, bad   status, always paired with a label
//
// The book also gives fixed jobs to the first three categorical colors, so the
// same object looks the same in every chapter:
//   intended  what the principal actually wants: the gold reward, the intended
//             behavior, the true objective (c3 aqua, drawn dashed)
//   proxy     the signal that is optimized or measured in its place: a reward
//             model, a metric, a written specification, a monitor's score (c2 orange)
//   system    the trained system: its policy, outputs, scores, or internal
//             state, and bands around them (c1 blue)
//   data      observations (ink dots with a paper halo)

export const C = {
  ink: "var(--fig-ink)",
  ink2: "var(--fig-ink-2)",
  ink3: "var(--fig-ink-3)",
  grid: "var(--fig-grid)",
  rule: "var(--fig-rule)",
  paper: "var(--fig-paper)",
  panel: "var(--fig-panel)",
  c1: "var(--fig-c1)", // blue
  c2: "var(--fig-c2)", // orange
  c3: "var(--fig-c3)", // aqua
  c4: "var(--fig-c4)", // yellow
  c5: "var(--fig-c5)", // magenta
  c6: "var(--fig-c6)", // green
  c7: "var(--fig-c7)", // violet
  c8: "var(--fig-c8)", // red
  good: "var(--fig-good)",
  warn: "var(--fig-warn)",
  bad: "var(--fig-bad)",
  // Role aliases.
  intended: "var(--fig-c3)",
  proxy: "var(--fig-c2)",
  proxyFill: "var(--fig-proxy-fill)", // translucent proxy color for regions
  system: "var(--fig-c1)",
  band: "var(--fig-band)", // translucent system color for bands
} as const;

export const CATEGORICAL = [C.c1, C.c2, C.c3, C.c4, C.c5, C.c6, C.c7, C.c8] as const;

// Type sizes in CSS pixels. One viewBox unit is one CSS pixel; 11 is the floor
// for any text a reader must read at 390 px.
export const TYPE = { small: 11, body: 12, label: 13, title: 14 } as const;
