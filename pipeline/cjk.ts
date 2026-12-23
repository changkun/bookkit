// Spacing in the Chinese edition. Markdown needs a space before a
// cross-reference or citation (`在 @sec-x 中`), but the rendered reference
// starts or ends with Chinese ("第 10 章", "（Lin 等，2022）"), and Chinese puts
// no space between characters. This pass removes a single space whose nearest
// visible neighbors on both sides are Chinese characters, or that touches
// full-width punctuation on either side, looking through tags. Other spaces
// next to Latin letters and digits stay, as the style rules want ("第 3 章",
// "使用 EUBO"). Math, code, and figures are left alone.
//
// Curly quotation marks are full-width punctuation in Chinese text and plain
// quotation marks in English text, with the same code points. English text
// stands on a Chinese page too: the title of a cited work, the original of a
// quotation. A pair of marks is an English one when the text just inside both
// marks is narrow (Latin letters, digits) and no Chinese character stands
// just outside either mark; its spaces stay (of “Report Cards” on). A quoted
// Latin word inside a Chinese sentence has a Chinese character on one side
// and is set as Chinese punctuation, without spaces (称为“token”的单位). An
// apostrophe after a letter (the models’ outputs) is an English mark too.

const WIDE = /[⺀-鿿　-〿＀-￯“”‘’]/;
const PUNCT = /[\u3000-\u303f\uff00-\uffef“”‘’]/;
const QUOTE = /[“”‘’]/;
const SKIP = /^<(pre|code|svg|script|style|textarea)\b/i;

export function tightenCjkSpaces(html: string): string {
  const parts = html.split(/(<[^>]+>)/);
  // For each part: is it text we may edit, and what visible text it carries.
  const editable: boolean[] = [];
  let skipTag: string | null = null, skipDepth = 0, katexDepth = 0;
  for (const p of parts) {
    if (p.startsWith("<")) {
      editable.push(false);
      if (skipTag) {
        if (new RegExp(`^<${skipTag}\\b`, "i").test(p)) skipDepth++;
        else if (new RegExp(`^</${skipTag}\\s*>`, "i").test(p) && --skipDepth === 0) skipTag = null;
      } else if (katexDepth) {
        if (/^<span\b/i.test(p)) katexDepth++;
        else if (/^<\/span\s*>/i.test(p)) katexDepth--;
      } else if (SKIP.test(p) && !/\/>$/.test(p)) {
        skipTag = SKIP.exec(p)![1]; skipDepth = 1;
      } else if (/^<span class="katex/.test(p)) katexDepth = 1;
      continue;
    }
    editable.push(!skipTag && !katexDepth);
  }
  // Visible neighbors: the last character before and the first after a
  // position, skipping tags; text inside skipped regions counts as non-Chinese.
  const visible = parts.map((p, i) => (p.startsWith("<") ? "" : editable[i] ? p : p ? "x" : ""));
  const prevChar = (i: number, k: number) => {
    if (k > 0) return parts[i][k - 1];
    for (let j = i - 1; j >= 0; j--) if (visible[j]) return visible[j].slice(-1);
    return "";
  };
  const nextChar = (i: number, k: number) => {
    if (k < parts[i].length - 1) return parts[i][k + 1];
    for (let j = i + 1; j < parts.length; j++) if (visible[j]) return visible[j][0];
    return "";
  };
  // The visible text as one string, to look from a quotation mark to its
  // partner: a text part at its place, a skipped region as one narrow letter.
  const start: number[] = [];
  let flat = "";
  for (let i = 0; i < parts.length; i++) { start.push(flat.length); flat += visible[i]; }
  const narrow = (c: string | undefined) => !!c && c !== " " && !WIDE.test(c);
  const han = (c: string | undefined) => !!c && WIDE.test(c) && !PUNCT.test(c);
  const past = (q: number, step: 1 | -1) => (flat[q + step] === " " ? flat[q + 2 * step] : flat[q + step]);
  // Is the mark at `m`, with the space at `m - 1` (an opening mark) or at
  // `m + 1` (a closing mark), an English one?
  const englishMark = (m: number, opening: boolean): boolean => {
    const c = flat[m];
    if (opening) {
      const close = c === "“" ? "”" : "’";
      if (c !== "“" && c !== "‘") return false;
      for (let q = m + 1; q < Math.min(flat.length, m + 600); q++) {
        if (flat[q] === close) return narrow(flat[m + 1]) && narrow(flat[q - 1]) && !han(flat[m - 2]) && !han(past(q, 1)) && (narrow(flat[m - 2]) || narrow(past(q, 1)));
      }
      return false;
    }
    if (c !== "”" && c !== "’") return false;
    const open = c === "”" ? "“" : "‘";
    for (let q = m - 1; q >= Math.max(0, m - 600); q--) {
      if (flat[q] === open) return narrow(flat[q + 1]) && narrow(flat[m - 1]) && !han(past(q, -1)) && !han(flat[m + 2]) && (narrow(past(q, -1)) || narrow(flat[m + 2]));
      if (flat[q] === c) break; // an earlier closing mark: this one has no partner
    }
    // Without a partner, ’ after a letter is an apostrophe.
    return c === "’" && narrow(flat[m - 1]) && narrow(flat[m + 2]);
  };
  for (let i = 0; i < parts.length; i++) {
    if (!editable[i] || !parts[i].includes(" ")) continue;
    let out = "";
    const s = parts[i];
    for (let k = 0; k < s.length; k++) {
      if (s[k] === " " && s[k - 1] !== " " && s[k + 1] !== " ") {
        const a = prevChar(i, k), z = nextChar(i, k);
        // An English quotation mark is narrow text, not full-width punctuation.
        // The position in the flat text is that of the unedited part: a part
        // is replaced after its loop.
        const at = start[i] + k;
        const narrowA = QUOTE.test(a) && flat[at - 1] === a && englishMark(at - 1, false);
        const narrowZ = QUOTE.test(z) && flat[at + 1] === z && englishMark(at + 1, true);
        const wideA = WIDE.test(a) && !narrowA, wideZ = WIDE.test(z) && !narrowZ;
        // Between two Chinese characters, or next to full-width punctuation on
        // either side ("。** 2020 年" renders "。2020 年"): no space.
        if ((wideA && wideZ) || (PUNCT.test(a) && !narrowA) || (PUNCT.test(z) && !narrowZ)) continue;
      }
      out += s[k];
    }
    parts[i] = out;
    visible[i] = out;
  }
  return parts.join("");
}

// A short table cell stays on one line. Chinese may break between any two
// characters, so a column of short cells beside a column of long ones is
// squeezed until it shows one character per line (相 above 同), or leaves one
// character alone on a second line (第 7 块第 0 above 头). English has no such
// case: a word does not break. A cell that holds Chinese and is at most `max`
// characters wide (a Chinese character or full-width mark counts 1, anything
// else a half) gets white-space: nowrap; longer cells, cells without Chinese,
// and cells with a line break, a formula or a block inside wrap as before.
export function keepShortCells(html: string, max: number): string {
  return html.replace(/<(td|th)(\s[^>]*)?>([\s\S]*?)<\/\1>/g, (whole, tag: string, attrs: string | undefined, inner: string) => {
    if (/<(?:br|p|ul|ol|div|pre|table|img|svg)\b|class="katex/i.test(inner)) return whole;
    const text = inner.replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/gi, "x").trim();
    if (!WIDE.test(text)) return whole;
    let width = 0;
    for (const c of text) width += WIDE.test(c) ? 1 : 0.5;
    if (width > max) return whole;
    const a = attrs ?? "";
    if (/white-space/.test(a)) return whole;
    const styled = /\sstyle="[^"]*"/.test(a)
      ? a.replace(/(\sstyle=")([^"]*?);?"/, (_m, open: string, css: string) => `${open}${css};white-space:nowrap"`)
      : `${a} style="white-space:nowrap"`;
    return `<${tag}${styled}>${inner}</${tag}>`;
  });
}

// A mark stays with the inline formula it touches, in every language. A browser
// breaks a line between a formula and the mark beside it, since the formula is a
// box and not a character, so a comma or a full stop can start a line, and an
// opening parenthesis or quotation mark can end one (a word joiner between the
// two does not prevent it). The formula and its marks are wrapped in a span that
// does not wrap (.math-mark) when the formula is one piece, which cannot break
// anyway, or when it shows at most `max` characters (.pieces: below 360 px such a
// formula may break after all, for lack of room). A longer formula of several
// pieces keeps its own places to break, because a phone column needs them.
// Measured on a book with 88,000 inline formulas in two languages: without the
// rule 448 marks were apart from their formula at 1280 px and 1,060 at 390 px.
const CLOSING = /^(?:[，。；：、！？）》」』”’…,.;:!?)\]'–-]|&quot;)/;
const OPENING = /(?:[（《「『“‘(\[]|&quot;)$/;
const WRAP = '<span class="math-mark">', WRAP_PIECES = '<span class="math-mark pieces">';
export function keepMathMarks(html: string, max: number): string {
  const open = '<span class="katex">';
  let out = "", at = 0;
  for (;;) {
    const start = html.indexOf(open, at);
    if (start < 0) break;
    // The end of this span: count the spans opened and closed inside it.
    const tag = /<span\b|<\/span\s*>/g;
    tag.lastIndex = start + open.length;
    let depth = 1, end = -1;
    for (let m = tag.exec(html); m; m = tag.exec(html)) {
      depth += m[0] === "<span" ? 1 : -1;
      if (depth === 0) { end = tag.lastIndex; break; }
    }
    if (end < 0) break;
    const formula = html.slice(start, end);
    const lead = OPENING.exec(html.slice(Math.max(at, start - 6), start))?.[0] ?? "";
    const before = html.slice(Math.max(0, start - lead.length - 40), start - lead.length);
    const display = before.endsWith('<span class="katex-display">') || before.endsWith(WRAP) || before.endsWith(WRAP_PIECES);   // displayed, or bound already
    const mark = CLOSING.exec(html.slice(end, end + 6))?.[0] ?? "";
    const pieces = formula.split('class="katex-base"').length - 1;
    const shown = formula.slice(formula.indexOf('class="katex-html"')).replace(/^[^>]*>|<[^>]*>|[\s\u200b]/g, "").replace(/&[a-z#0-9]+;/gi, "x").length + pieces - 1;   // a sign between two pieces has space around it
    if ((mark || lead) && !display && (pieces <= 1 || shown <= max)) {
      out += html.slice(at, start - lead.length) + `${pieces <= 1 ? WRAP : WRAP_PIECES}${lead}${formula}${mark}</span>`;
      at = end + mark.length;
    } else {
      out += html.slice(at, end);
      at = end;
    }
  }
  return out + html.slice(at);
}
