// Number formatting for labels and readouts.

// An exponent in superscript digits: sup(-4) is "⁻⁴".
export function sup(e: number): string {
  return String(e).replace("-", "⁻").replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)]);
}

// Significant figures for a reader, the same in every language: no trailing
// zeros, a true minus sign, a comma between thousands from 10,000 up, and from
// 100,000 up or below 0.001 a power of ten that always keeps its factor
// (1×10⁻⁴). The text is for display: Number() reads neither the comma nor the
// power, so round a value with toPrecision, not with this.
export function sig(v: number, n = 3): string {
  if (!Number.isFinite(v)) return String(v);
  // Rounded first, so that 99,999 to three figures is written as 100,000 is.
  const r = Number(v.toPrecision(n));
  const a = Math.abs(r);
  const sign = r < 0 ? "−" : "";
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) {
    const [m, e] = a.toExponential().split("e");
    return `${sign}${m}×10${sup(Number(e))}`;
  }
  const [whole, part] = String(a).split(".");
  const digits = a >= 1e4 ? whole.replace(/\B(?=(\d{3})+$)/g, ",") : whole;
  return sign + digits + (part ? `.${part}` : "");
}

export function fixed(v: number, d = 2): string {
  return v.toFixed(d).replace(/^-(?=0\.0*$)/, "").replace("-", "−");
}

export function pct(v: number, d = 0): string {
  return `${(v * 100).toFixed(d)}%`;
}

// A rate in percent to n significant figures: 0.95 is "95%", 0.00213 is
// "0.213%". A slider with `percent` shows its value this way, so a readout
// that prints the same value with it always agrees with the slider, and a
// value below 1% never rounds to 0%.
export function pctSig(v: number, n = 3): string {
  return `${sig(Number((v * 100).toPrecision(10)), n)}%`;
}

// Tick labels: as few digits as the step needs.
export function tick(v: number, step: number): string {
  const d = Math.max(0, -Math.floor(Math.log10(Math.abs(step) || 1) + 1e-9));
  return fixed(v, Math.min(d, 6));
}

// "{n} observation{n:s}" style templates: {key} substitutes, {key:one/many}
// picks a plural form from the numeric value of key.
export function tpl(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)(?::([^}/]*)\/([^}]*))?\}/g, (_, k, one, many) => {
    const v = vars[k];
    if (one !== undefined) return Number(v) === 1 ? one : many;
    return v === undefined ? `{${k}}` : String(v);
  });
}
