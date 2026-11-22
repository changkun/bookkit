// SVG files placed into a page as markup, so the page's theme reaches them.
//
// A figure a note embeds as an image (![...](figures/x.svg)) follows the
// system's color scheme, not the page's: its own <style> says
// @media (prefers-color-scheme: dark) { ... }, and inside an <img> nothing of
// the page applies. inlineSvg puts the drawing into the page instead:
//
//   - the dark rules apply when the page is dark, by the reader's choice
//     (data-theme="dark" on the root) or by the system's when the page
//     follows it (any data-theme but "light");
//   - every rule of the file is scoped to this one drawing, since a <style>
//     inside inline SVG would otherwise style the whole page;
//   - ids are made unique, since two drawings on a page may both call a clip
//     path "clip0", and every reference (url(#...), href="#...") follows;
//   - the root loses its fixed size and keeps its viewBox: it fills the
//     column up to its own width and keeps its shape;
//   - it is an image to assistive technology, named by the alt text.
//
// inkSvg places a mark (a logo) that takes the color of the text around it.

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// The file without what only a standalone document needs.
function body(src: string): { open: string; attrs: string; rest: string } | undefined {
  const s = src.replace(/<\?xml[\s\S]*?\?>/g, "").replace(/<!DOCTYPE[^>\[]*(\[[\s\S]*?\])?[^>]*>/gi, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<metadata[\s\S]*?<\/metadata>/g, "");
  const m = /<svg\b([^>]*)>/.exec(s);
  const end = s.lastIndexOf("</svg>");
  if (!m || end < 0) return undefined;
  return { open: m[0], attrs: m[1], rest: s.slice(m.index + m[0].length, end) };
}

const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`).exec(attrs)?.[1];
const without = (attrs: string, ...names: string[]) => names.reduce((a, n) => a.replace(new RegExp(`(^|\\s)${n}\\s*=\\s*"[^"]*"`, "g"), "$1"), attrs).replace(/\s+/g, " ").trim();

// A length of the root in CSS pixels ("559.8875pt" is 746.5).
function px(v: string | undefined): number | undefined {
  const m = /^\s*([\d.]+)\s*(px|pt|pc|mm|cm|in)?\s*$/.exec(v ?? "");
  if (!m) return undefined;
  const k = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[m[2] ?? "px"]!;
  return Number(m[1]) * k;
}

// Every id of the drawing gets the prefix, and so does every reference to one.
function uniqueIds(s: string, prefix: string): string {
  const ids = new Set([...s.matchAll(/\bid\s*=\s*"([^"]+)"/g)].map((m) => m[1]));
  if (!ids.size) return s;
  return s
    .replace(/\bid\s*=\s*"([^"]+)"/g, (_all, id: string) => `id="${prefix}${id}"`)
    .replace(/url\(\s*(["']?)#([^)"']+)\1\s*\)/g, (all, _q: string, id: string) => (ids.has(id) ? `url(#${prefix}${id})` : all))
    .replace(/((?:xlink:)?href|aria-labelledby|aria-describedby)\s*=\s*"#?([^"]+)"/g, (all, name: string, id: string) => (ids.has(id) ? `${name}="${name.startsWith("aria") ? "" : "#"}${prefix}${id}"` : all));
}

// Split at the top level of a stylesheet or a selector list: not inside
// brackets, parentheses, or quotes.
function split(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", cur = "";
  for (const ch of s) {
    if (quote) { if (ch === quote) quote = ""; cur += ch; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

// The rules of a stylesheet, one level deep: "selector { declarations }" or
// "@rule ... { rules }". Returns undefined when the text is not that simple.
function rules(css: string): Array<{ head: string; body: string }> | undefined {
  const out: Array<{ head: string; body: string }> = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) { if (css.slice(i).trim()) return undefined; break; }
    let depth = 1, j = open + 1;
    for (; j < css.length && depth; j++) { if (css[j] === "{") depth++; else if (css[j] === "}") depth--; }
    if (depth) return undefined;
    out.push({ head: css.slice(i, open).trim(), body: css.slice(open + 1, j - 1) });
    i = j;
  }
  return out;
}

const DARK = /^@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)$/i;

// A file's stylesheet for use inside a page: every selector under `scope`,
// and the system-dark block as the page's dark theme.
export function scopeCss(css: string, scope: string): string {
  const top = rules(css.replace(/<!\[CDATA\[|\]\]>/g, ""));
  if (!top) return css;
  const scoped = (selectors: string, lead = "") => split(selectors, ",").map((sel) => {
    const s = sel.trim();
    // A rule for the drawing's own root is a rule for the scope itself.
    return `${lead}${/^(svg|:root)(?![\w-])/.test(s) ? s.replace(/^(svg|:root)/, scope) : `${scope} ${s}`}`;
  }).join(",");
  const plain = (list: Array<{ head: string; body: string }>, lead = "") => list.map((r) => `${scoped(r.head, lead)}{${r.body.trim()}}`).join("");
  return top.map((r) => {
    if (!r.head.startsWith("@")) return plain([r]);
    const inner = rules(r.body);
    // @font-face, @keyframes, and anything not made of rules stay as written.
    if (!inner || /^@(font-face|keyframes|-webkit-keyframes|page|property)\b/i.test(r.head) || inner.some((x) => x.head.startsWith("@"))) return `${r.head}{${r.body}}`;
    if (!DARK.test(r.head)) return `${r.head}{${plain(inner)}}`;
    // Dark by the reader's choice, or by the system's when the page follows it.
    return `${plain(inner, ':root[data-theme="dark"] ')}@media (prefers-color-scheme: dark){${plain(inner, ':root:not([data-theme="light"]) ')}}`;
  }).join("");
}

// The drawing as markup for a page, or undefined when the file is not one.
// `id` names it within the page ("s3"); `label` is its accessible name.
export function inlineSvg(src: string, o: { id: string; label: string }): string | undefined {
  const b = body(src);
  if (!b) return undefined;
  const scope = `sv-${o.id}`;
  const width = px(attr(b.attrs, "width")), height = px(attr(b.attrs, "height"));
  let viewBox = attr(b.attrs, "viewBox");
  if (!viewBox && width && height) viewBox = `0 0 ${attr(b.attrs, "width")!.replace(/[a-z]+$/, "")} ${attr(b.attrs, "height")!.replace(/[a-z]+$/, "")}`;
  if (!viewBox) return undefined; // without a viewBox it cannot follow the column's width
  const natural = width ?? Number(viewBox.split(/[\s,]+/)[2]);
  const cls = [attr(b.attrs, "class"), "note-svg", scope].filter(Boolean).join(" ");
  const style = [attr(b.attrs, "style")?.replace(/;\s*$/, ""), `max-width:${Math.round(natural * 10) / 10}px`].filter(Boolean).join(";");
  const kept = without(b.attrs, "width", "height", "viewBox", "class", "style", "role", "aria-label", "version");
  const inner = uniqueIds(b.rest, `${o.id}-`).replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/g, (_all, a: string, css: string) => `<style${a}>${scopeCss(css, `.${scope}`)}</style>`);
  return `<svg ${kept ? `${kept} ` : ""}viewBox="${esc(viewBox)}" width="100%" class="${esc(cls)}" style="${esc(style)}" role="img" aria-label="${esc(o.label)}">${inner}</svg>`;
}

// A mark drawn in the color of the text around it (a logo in a header, an
// organization's mark in a footer). Fixed fills and strokes give way to
// currentColor in the stylesheet (.ink-svg); here the file only loses its
// size and gets ids of its own.
export function inkSvg(src: string, o: { id: string; cls: string }): string {
  const b = body(src);
  if (!b) throw new Error("not an SVG file (no <svg> root)");
  const viewBox = attr(b.attrs, "viewBox") ?? (px(attr(b.attrs, "width")) && px(attr(b.attrs, "height")) ? `0 0 ${px(attr(b.attrs, "width"))} ${px(attr(b.attrs, "height"))}` : undefined);
  if (!viewBox) throw new Error("the SVG needs a viewBox, or a width and a height");
  const kept = without(b.attrs, "width", "height", "viewBox", "class", "role", "aria-label", "aria-hidden", "version");
  return `<svg ${kept ? `${kept} ` : ""}viewBox="${esc(viewBox)}" class="ink-svg ${esc(o.cls)}" aria-hidden="true" focusable="false">${uniqueIds(b.rest, `${o.id}-`)}</svg>`;
}
