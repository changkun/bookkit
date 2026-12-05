// The book's structure: <lang>/book.yml lists the front matter, the parts with
// their chapters, and the appendices. This module reads it, numbers the
// chapters (1, 2, ... across parts; A, B, ... for appendices), and gives every
// page its output path. Each chapter file may open with YAML front matter:
//
//   ---
//   status: draft            # outline | draft | review | done
//   synopsis: One or two sentences shown on the part page.
//   brief: {ideas: [...], evidence: [...], open: [...]}   # the "In brief" box (brief.ts)
//   sources: [Rasmussen and Williams 2006]   # where the material comes from, for editors
//   ---
//
// A book may add keys of its own (a hook reads them from page.meta). A book of
// plain notes has no book.yml: loadPlainBook builds the same structure from
// the page list in book.config.ts.

import { readFileSync, existsSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import type { Lang } from "./i18n.ts";

export interface Page {
  file: string; // source path, relative to the repo root
  href: string; // output path, root-relative ("en/foundations/02-probability.html")
  kind: "chapter" | "appendix" | "front" | "part" | "index" | "source";
  num: string; // "3", "A", "I" for parts, "" otherwise
  part?: PartInfo;
  meta: { status?: string; synopsis?: string; brief?: unknown; sources?: string[]; title?: string; [key: string]: unknown };
  src: string; // markdown without front matter
  untranslated?: boolean; // a translated edition fell back to the English source
}

export interface PartInfo {
  id: string;
  num: string; // roman numeral
  title: string;
  intro?: Page;
  chapters: Page[];
}

export interface Book {
  lang: Lang;
  title: string;
  subtitle: string;
  author: string;
  repo?: string;
  url?: string; // the published site's root, ending in /
  front: Page[];
  parts: PartInfo[];
  appendices: Page[];
  back: Page[];
  pages: Page[]; // reading order
  // A book of plain notes: pages sit at the site's root; home: it has a landing page of its own;
  // base: a translation of the notes, whose pages sit under this directory ("zh/").
  plain?: { content: string; home?: boolean; base?: string };
}

// Parts are numbered with Roman numerals from I, or from 0 when book.yml sets
// `first_part: 0` (a book whose first part is a part zero of prerequisites).
const ROMAN = ["0", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export function splitFrontMatter(raw: string): { meta: Page["meta"]; src: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
  if (!m) return { meta: {}, src: raw };
  const meta = (parseYaml(m[1]) ?? {}) as Page["meta"];
  return { meta, src: raw.slice(m[0].length) };
}

// A translated edition lists the same files as the original one (English,
// unless the config says otherwise). While a page is not translated yet, it is
// built from the original and marked, so numbering and cross-references stay
// complete; a strict build refuses that.
function load(lang: string, file: string, kind: Page["kind"], num: string, part: PartInfo | undefined, original: string): Page {
  let path = `${lang}/${file}`;
  let untranslated = false;
  if (!existsSync(path) && lang !== original && existsSync(`${original}/${file}`)) { path = `${original}/${file}`; untranslated = true; }
  if (!existsSync(path)) throw new Error(`book.yml lists ${path}, which does not exist`);
  const { meta, src } = splitFrontMatter(readFileSync(path, "utf8"));
  const href = `${lang}/${file.replace(/\.md$/, ".html")}`;
  return { file: path, href, kind, num, part, meta, src, untranslated };
}

interface BookYml {
  title: string;
  subtitle?: string;
  author?: string;
  repo?: string;
  url?: string;
  first_part?: number;
  front?: string[];
  parts?: Array<{ id: string; title: string; intro?: string; chapters: string[] }>;
  appendices?: string[];
  back?: string[];
}

export function loadBook(lang: Lang = "en", original: Lang = "en"): Book {
  const y = parseYaml(readFileSync(`${lang}/book.yml`, "utf8")) as BookYml;
  const front = (y.front ?? []).map((f) => load(lang, f, f === "index.md" ? "index" : "front", "", undefined, original));
  let n = 0;
  const start = y.first_part === 0 ? 0 : 1;
  const parts: PartInfo[] = (y.parts ?? []).map((p, i) => {
    const part: PartInfo = { id: p.id, num: ROMAN[i + start], title: p.title, chapters: [] };
    if (p.intro) part.intro = load(lang, p.intro, "part", ROMAN[i + start], part, original);
    part.chapters = p.chapters.map((c) => load(lang, c, "chapter", String(++n), part, original));
    return part;
  });
  const appendices = (y.appendices ?? []).map((f, i) => load(lang, f, "appendix", String.fromCharCode(65 + i), undefined, original));
  const back = (y.back ?? []).map((f) => load(lang, f, "front", "", undefined, original));
  const pages: Page[] = [...front];
  for (const p of parts) {
    if (p.intro) pages.push(p.intro);
    pages.push(...p.chapters);
  }
  pages.push(...appendices, ...back);
  return { lang, title: y.title, subtitle: y.subtitle ?? "", author: y.author ?? "", repo: y.repo, url: process.env.BOOK_URL || y.url, front, parts, appendices, back, pages };
}

// A book of plain notes: the pages named in book.config.ts, in that order,
// read from one directory. There are no parts and no numbering (a note that
// wants a number writes it in its title), and a page's address is its file
// name at the site's root: docs/01-read.md is 01-read.html. Front matter is
// read when a note has it, and not asked for.
export interface PlainBook {
  content: string;
  pages: string[];
  home?: string; // a Markdown file anywhere in the repository, rendered as the site's index.html
  lang?: Lang;
  title?: string;
  subtitle?: string;
  author?: string;
  repo?: string;
  url?: string;
  // Set for a translation of the notes: the original's directory and landing page,
  // the notes it is translated from. The pages are written under <lang>/, and a page
  // the translation does not have yet is read from the original's directory and
  // marked untranslated.
  from?: { content: string; home?: string };
}

export function loadPlainBook(c: PlainBook): Book {
  const lang = c.lang ?? "en";
  const dir = c.content.replace(/\/+$/, "");
  const from = c.from && { content: c.from.content.replace(/\/+$/, ""), home: c.from.home };
  const base = from ? `${lang}/` : "";
  const front = c.pages.map((f): Page => {
    let path = `${dir}/${f}`;
    const untranslated = !!from && !existsSync(path);
    if (untranslated) path = `${from.content}/${f}`;
    if (!existsSync(path)) throw new Error(`book.config.ts lists ${path}, which does not exist`);
    const { meta, src } = splitFrontMatter(readFileSync(path, "utf8"));
    return { file: path, href: base + f.replace(/\.md$/, ".html"), kind: f === "index.md" ? "index" : "front", num: "", meta, src, ...(untranslated ? { untranslated } : {}) };
  });
  // The landing page: a file of its own, first in reading order, the site's index.html.
  // A translation's is its own file, or the original's while it has none.
  const home = from?.home !== undefined && (c.home === undefined || !existsSync(c.home)) ? { file: from.home, untranslated: true } : c.home !== undefined ? { file: c.home } : undefined;
  if (home) {
    if (!existsSync(home.file)) throw new Error(`book.config.ts names ${home.file} as the landing page, which does not exist`);
    if (front.some((p) => p.href === `${base}index.html`)) throw new Error(`book.config.ts names ${home.file} as the landing page, and pages lists an index.md too; keep one`);
    const { meta, src } = splitFrontMatter(readFileSync(home.file, "utf8"));
    front.unshift({ file: home.file.replace(/^\.\//, ""), href: `${base}index.html`, kind: "index", num: "", meta, src, ...(home.untranslated ? { untranslated: true } : {}) });
  }
  return {
    lang, title: c.title ?? "", subtitle: c.subtitle ?? "", author: c.author ?? "", repo: c.repo, url: process.env.BOOK_URL || c.url,
    front, parts: [], appendices: [], back: [], pages: [...front], plain: { content: dir, ...(home ? { home: true } : {}), ...(from ? { base } : {}) },
  };
}

// Where each edition of a book of plain notes keeps each page: the file it is
// read from (once translated, for a translation) and the page's address. The
// links of a page are resolved with it (pipeline/sources.ts), so a link to a
// note's file leads to that note's page in the edition the file belongs to.
export function plainPageFiles(c: PlainBook & { translations?: Partial<Record<Lang, { content: string; home?: string }>> }): Map<Lang, Map<string, string>> {
  const lang = c.lang ?? "en";
  const edition = (content: string, home: string | undefined, base: string) => {
    const files = new Map<string, string>();
    if (home !== undefined) files.set(home.replace(/^\.\//, ""), `${base}index.html`);
    for (const f of c.pages) files.set(`${content.replace(/\/+$/, "")}/${f}`, base + f.replace(/\.md$/, ".html"));
    return files;
  };
  const out = new Map<Lang, Map<string, string>>([[lang, edition(c.content, c.home, "")]]);
  for (const [l, t] of Object.entries(c.translations ?? {}) as Array<[Lang, { content: string; home?: string }]>) out.set(l, edition(t.content, t.home, `${l}/`));
  return out;
}
