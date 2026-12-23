// Build a book into _site/. Run from the book's root:
//
//   bookkit build                full build, fails on any error
//   bookkit build --lenient      report errors but still write the site
//   bookkit build --only en      build one edition
//   bookkit build --out <dir>    write somewhere other than _site/
//   bookkit build --gallery      add a page that embeds every figure module
//   bookkit build --dev          unminified script with source maps (bookkit dev)
//   bookkit build --any-bookkit  do not hold the bookkit checkout to the book's pin
//
// Every edition the config names is built (en and zh, each if its
// <lang>/book.yml exists; or the notes of a book of plain notes, and their
// translation when the config names one). Steps for each: read its structure
// and every page; parse all pages so labels, numbers, and citations are known
// book-wide; render each page with cross-references, per-section and
// per-chapter reference lists, and static figure SVG; write the pages with
// relative links; bundle the client script with one lazy chunk per figure;
// copy KaTeX and the stylesheet.
//
// What only one book does (its films, its exercise scripts) joins at the hooks
// its config lists (config.ts, Hooks); the comments below mark where each runs.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import * as esbuild from "esbuild";
import { KIT, loadConfig, pinProblem, type BuildCtx, type EditionRender, type Hooks, type ResolvedConfig } from "./config.ts";
import { loadBook, loadPlainBook, plainPageFiles, type Book, type Page } from "./pipeline/book.ts";
import { parseBib } from "./pipeline/bib.ts";
import { citeLabels, entryHtml, inlineLabel, workTitleHtml, type Bib } from "./pipeline/cite.ts";
import { UI, extendUI, partName, type Lang } from "./pipeline/i18n.ts";
import { keepMathMarks, keepShortCells, tightenCjkSpaces } from "./pipeline/cjk.ts";
import { createMarkdown, newEnv, type ChapterEnv, type Label } from "./pipeline/markdown.ts";
import { parseBrief, renderBrief } from "./pipeline/brief.ts";
import { page as shell, seriesBlock, type SiteOptions } from "./pipeline/layout.ts";
import { rootPage } from "./pipeline/root.ts";
import { createLinks, renderSource, type Links } from "./pipeline/sources.ts";
import { inkSvg } from "./pipeline/svg.ts";
import { themeCss } from "./pipeline/theme.ts";
import { figureFiles, loadFigures, registrySource } from "./figures/registry.ts";
import type { AnyFigure } from "./figures/types.ts";

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const stripTags = (s: string) => s.replace(/<annotation[\s\S]*?<\/annotation>/g, "").replace(/<span class="katex-mathml">[\s\S]*?<\/span>(?=<span class="katex-html")/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

const STATUS = ["outline", "draft", "review", "done"];

// The flags the engine reads. A book's hooks may read more (config key `flags`).
const FLAGS = ["--lenient", "--gallery", "--dev", "--any-bookkit"];
const VALUED = ["--out", "--only"];

function loadBibs(dir: string | false): Bib {
  const bib: Bib = new Map();
  if (!dir || !existsSync(dir)) return bib;
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".bib")).sort()) {
    for (const e of parseBib(readFileSync(`${dir}/${f}`, "utf8"), `${dir}/${f}`)) {
      if (bib.has(e.key)) throw new Error(`duplicate bib key ${e.key} in ${dir}/${f} and ${bib.get(e.key)!.file}`);
      bib.set(e.key, e);
    }
  }
  // Renamed and merged keys (written by tools/refs/enrich.ts) stay citable:
  // the old key resolves to the entry under its new key.
  if (existsSync(`${dir}/rekey.json`)) {
    const rekey = JSON.parse(readFileSync(`${dir}/rekey.json`, "utf8")) as Record<string, string>;
    for (const [from, to] of Object.entries(rekey)) {
      let target = to, hops = 0;
      while (!bib.has(target) && rekey[target] && hops++ < 10) target = rekey[target];
      const e = bib.get(target);
      if (e && !bib.has(from)) bib.set(from, e);
    }
  }
  return bib;
}

interface Edition extends EditionRender { links?: Links }

// A translation of a book of plain notes (config key `translations`), by its
// language; undefined for the notes themselves and in a book with editions.
const translationOf = (config: ResolvedConfig, lang: Lang) => config.content !== undefined && lang !== config.editions[0] ? config.translations?.[lang] : undefined;

// Where an edition's pages are written: "en/" for an edition, the site's root
// for a book of plain notes, "zh/" for its translation.
const baseOf = (book: Book) => book.plain ? book.plain.base ?? "" : `${book.lang}/`;

// One edition (en, zh): parse every page so labels, numbers, and citations
// are known edition-wide, then render each page with its reference lists, and
// the part pages, contents, and bibliography that the build writes itself.
function renderEdition(lang: Lang, bib: Bib, ctx: BuildCtx): Edition {
  const { config, figures } = ctx;
  const hooks = config.hookList;
  const ui = UI[lang];
  const t = translationOf(config, lang);
  const book = config.content === undefined ? loadBook(lang, config.original)
    : t ? loadPlainBook({
      ...config, content: t.content, pages: config.pages!, home: t.home, lang,
      title: t.title ?? config.title, subtitle: t.subtitle ?? config.subtitle, author: t.author ?? config.author,
      from: { content: config.content, home: config.home },
    })
    : loadPlainBook({ ...config, content: config.content, pages: config.pages! });
  // --gallery adds a page that embeds every figure module with its defaults,
  // for looking at figures before (or regardless of) the chapters that use them.
  if (lang === config.editions[0] && ctx.has("--gallery")) {
    const names = config.figures ? figureFiles(config.figures).map((f) => f.name) : [];
    const src = "# Figure gallery {#sec-gallery}\n\nEvery figure module with its default parameters. Development only.\n\n"
      + names.map((n) => "## " + n + " {.unnumbered}\n\n```{figure}\n//| figure: " + n + "\n//| fig-cap: \"" + n + "\"\n```\n").join("\n");
    const g = { file: "(gallery)", href: `${book.plain ? "" : `${lang}/`}_gallery.html`, kind: "front" as const, num: "", meta: {}, src };
    book.back.push(g);
    book.pages.push(g);
  }
  // A book of plain notes with translations: every edition's pages by their files.
  const files = config.content !== undefined && config.editions.length > 1 ? plainPageFiles({ ...config, content: config.content, pages: config.pages! }) : undefined;
  const base = baseOf(book);
  // A book that resolves its links looks every relative one up (pipeline/sources.ts).
  const github = typeof config.sources === "object" ? config.sources : {};
  const links = config.sources ? createLinks(book, book.plain?.content ?? lang, base, {
    directories: github.directories, repo: book.repo, branch: github.branch, path: github.path, images: config.images, ui,
    ...(files ? { editions: {
      pages: {
        own: files.get(lang)!,
        other: new Map([...files].filter(([l]) => l !== lang).flatMap(([, m]) => [...m])),
        ...(t ? { fallback: new Map([...files.get(config.editions[0])!].map(([f, h]) => [f, base + h])) } : {}),
      },
      ...(t ? { original: { content: config.content!, base: "" } } : {}),
    } } : {}),
  }) : undefined;
  const md = createMarkdown({ bib, figures, lang, callouts: config.callouts, macros: config.macros, titleNumber: config.titleNumber, links: links?.resolver });
  const labels = new Map<string, Label>();
  const errors: string[] = [];
  // A translation of plain notes names the file it lacks; an edition, the page.
  const lacking = new Map([...(files?.get(lang) ?? [])].map(([f, h]) => [h, f]));
  if (config.checks.translated && lang !== config.original) for (const p of book.pages) if (p.untranslated) errors.push(book.plain ? `${lacking.get(p.href) ?? p.href}: not translated yet (built from ${p.file})` : `${lang}/${p.file.replace(new RegExp(`^${config.original}/`), "")}: not translated yet (built from ${p.file})`);

  // Phase 1: parse every page.
  const parsed = book.pages.map((p) => {
    const kind = p.kind === "appendix" ? "appendix" : p.kind === "chapter" ? "chapter" : p.kind === "part" ? "part" : "front";
    const env = newEnv({ num: kind === "front" ? "" : p.num, kind, href: p.href, file: p.file }, labels);
    // Hook `source`: the page's Markdown before it is parsed.
    const src = hooks.reduce((s, h) => h.source ? h.source(s, p, lang) : s, p.src);
    const tokens = md.parse(src, env);
    // Every chapter, part page, and the landing page opens with a brief.
    const brief = p.meta.brief === undefined ? undefined : parseBrief(p.meta.brief, md, env, config.brief);
    if (config.checks.brief && p.meta.brief === undefined && p.meta.status !== "outline" && (p.kind === "chapter" || p.kind === "part" || p.kind === "index")) env.errors.push(`${p.file}: no brief in the front matter (CONVENTIONS.md, Briefs)`);
    if (config.checks.status && p.kind === "chapter" && !STATUS.includes(p.meta.status ?? "")) env.errors.push(`${p.file}: the front matter must give a status (${STATUS.join(", ")})${p.meta.status ? `, not "${p.meta.status}"` : ""}`);
    return { p, env, tokens, brief };
  });
  const allCites = parsed.flatMap((x) => x.env.cites);
  const labelsByKey = citeLabels(bib, allCites);
  const titles = new Map<string, string>();
  for (const { p, env } of parsed) {
    const html = env.title ? md.renderer.renderInline(env.title.children, md.options, env) : esc(p.meta.title ?? p.file);
    titles.set(p.href, html);
  }
  const byAuthor = (a: string, b: string) => labelsByKey.get(a)!.authors.localeCompare(labelsByKey.get(b)!.authors) || labelsByKey.get(a)!.year.localeCompare(labelsByKey.get(b)!.year);
  const short = (k: string) => inlineLabel(labelsByKey.get(k)!, "narrative", lang);
  // Where each work is cited, for the bibliography's backlinks and part pages.
  const citedIn = new Map<string, Array<{ href: string; sec: string; num: string; page: string }>>();

  const rendered = new Map<string, { body: string; env: ChapterEnv }>();
  const ed: Edition = { lang, book, md, ui, bib, titles, labels, labelsByKey, rendered, parsed, errors, links };

  // Phase 2: render.
  for (const { p, env, tokens, brief } of parsed) {
    env.citeLabels = labelsByKey;
    let body = md.renderer.render(tokens, md.options, env);
    // The brief goes where the page marks it, or right below the title.
    if (brief) {
      // Hook `briefBox`: the box before it is placed.
      const box = hooks.reduce((b, h) => h.briefBox ? h.briefBox(b, p, ed) : b, renderBrief(brief, md, env, ui));
      body = body.includes("<!--BRIEF-->") ? body.replace("<!--BRIEF-->", box) : body.replace(/<\/h1>\n/, (h: string) => h + box);
    }
    // Hook `page`: the page with its brief, before its reference lists.
    if (hooks.some((h) => h.page)) {
      const r = { page: p, env, brief, body };
      for (const h of hooks) h.page?.(r, ed);
      body = r.body;
    }
    if (env.section !== undefined) body += `<!--SECREFS:${env.section}-->\n`;
    // Per-section reference lists.
    const secNum = new Map(env.sectionOrder.map((s) => [s.id, s]));
    body = body.replace(/<!--SECREFS:([^>]*?)-->/g, (_: string, id: string) => {
      const keys = env.sectionCites.get(id);
      const sec = secNum.get(id);
      for (const k of keys ?? []) {
        const list = citedIn.get(k) ?? [];
        list.push({ href: p.href, sec: id === "_intro" ? "" : id, num: sec?.num ?? "", page: p.href });
        citedIn.set(k, list);
      }
      if (!keys?.length || p.kind === "index") return "";
      if (/^(further-reading|references)$/.test(id)) return "";
      const items = keys.map((k) => {
        const e = bib.get(k);
        if (!e) return "";
        return `<li><a href="#ref-${esc(k)}">${esc(short(k))}</a> ${workTitleHtml(e.fields.title)}</li>`;
      }).join("");
      const where = sec?.num ? ui.section(sec.num) : id === "_intro" ? ui.theIntroduction : ui.thisSection;
      return `<details class="sec-refs"><summary>${esc(ui.citedInSection(where))} <span class="sec-refs-n">${keys.length}</span></summary><ol>${items}</ol></details>\n`;
    });
    // Per-chapter reference list.
    const keys = [...new Set(env.cites)].filter((k) => bib.has(k));
    if (keys.length && p.kind !== "index") {
      keys.sort(byAuthor);
      const secs = (k: string) => [...env.sectionCites.entries()].filter(([, ks]) => ks.includes(k)).map(([id]) => secNum.get(id)).filter((s) => s?.num);
      const items = keys.map((k) => {
        const back = secs(k).map((s) => `<a href="#${esc(s!.id)}">§${esc(s!.num)}</a>`).join(" ");
        return `<li id="ref-${esc(k)}">${entryHtml(bib.get(k)!, labelsByKey.get(k), lang)}${back ? ` <span class="ref-back">${esc(ui.citedIn)} ${back}</span>` : ""}</li>`;
      }).join("\n");
      body += `<section class="references"><h2 id="references" class="unnumbered">${esc(ui.references)}</h2><ol class="ref-list">\n${items}\n</ol></section>\n`;
      env.toc.push({ level: 2, id: "references", num: "", inline: null });
    }
    if (lang === "zh") body = tightenCjkSpaces(body);
    if (lang === "zh" && config.tables?.keep) body = keepShortCells(body, config.tables.keep);
    if (config.math?.mark) body = keepMathMarks(body, config.math.mark);
    rendered.set(p.href, { body, env });
  }

  // Hook `edition`: every page is rendered; the lists below are not yet added.
  for (const h of hooks) h.edition?.(ed);

  // Part pages: the intro text, then the chapters with synopses, then every
  // work the part's chapters cite.
  for (const part of book.parts) {
    if (!part.intro) continue;
    const r = rendered.get(part.intro.href)!;
    const list = part.chapters.map((c) => {
      const st = c.meta.status === "outline" ? ` <span class="badge">${esc(ui.notWritten)}</span>` : "";
      return `<li><a href="@@ROOT@@${esc(c.href)}"><span class="part-ch-num">${esc(c.num)}</span> <span class="part-ch-title">${titles.get(c.href)}</span></a>${st}${c.meta.synopsis ? `<p>${esc(c.meta.synopsis)}</p>` : ""}</li>`;
    }).join("\n");
    let extra = `<h2 id="chapters" class="unnumbered">${esc(ui.chaptersInPart)}</h2><ol class="part-chapters">${list}</ol>\n`;
    const partKeys = new Set(part.chapters.flatMap((c) => rendered.get(c.href)!.env.cites).filter((k) => bib.has(k)));
    if (partKeys.size) {
      const items = [...partKeys].sort(byAuthor).map((k) => {
        const where = [...new Set((citedIn.get(k) ?? []).filter((c) => part.chapters.some((ch) => ch.href === c.href)).map((c) => c.href))]
          .map((h) => `<a href="@@ROOT@@${esc(h)}#ref-${esc(k)}">${esc(ui.chapterShort(book.pages.find((x) => x.href === h)!.num))}</a>`).join(" ");
        return `<li id="ref-${esc(k)}">${entryHtml(bib.get(k)!, labelsByKey.get(k), lang)} <span class="ref-back">${where}</span></li>`;
      }).join("\n");
      extra += `<section class="references"><h2 id="references" class="unnumbered">${esc(ui.referencesForPart(partName(lang, part.num)))}</h2><p class="refs-note">${esc(ui.worksInPart(partKeys.size))}</p><ol class="ref-list">\n${items}\n</ol></section>\n`;
    }
    r.body += extra;
    r.env.toc.push({ level: 2, id: "chapters", num: "", inline: null });
  }

  // The landing page carries the whole table of contents: every part with
  // its chapters, set in columns so the book's shape is visible at a glance.
  // A book of plain notes lists its pages in one column.
  for (const home of book.front.filter((p) => p.kind === "index")) {
    const r = rendered.get(home.href)!;
    // Hook `tocEntry`: what a book adds after a chapter's title.
    const more = (c: Page) => hooks.map((h) => h.tocEntry?.(c, ed) ?? "").join("");
    const li = (c: Page) => `<li><a href="@@ROOT@@${esc(c.href)}"><span class="bt-n">${esc(c.num)}</span><span>${titles.get(c.href)}${more(c)}</span></a></li>`;
    const sections = book.parts.map((part) => {
      const head = `<span class="bt-num">${esc(partName(lang, part.num))}</span>${esc(part.title)}`;
      return `<section class="bt-part"><h3>${part.intro ? `<a href="@@ROOT@@${esc(part.intro.href)}">${head}</a>` : head}</h3><ol>${part.chapters.map(li).join("")}</ol></section>`;
    });
    if (book.appendices.length) sections.push(`<section class="bt-part"><h3><span class="bt-num">${esc(ui.appendices)}</span></h3><ol>${book.appendices.map(li).join("")}</ol></section>`);
    if (book.plain) sections.push(`<section class="bt-part"><ol>${book.front.filter((p) => p.kind !== "index").map(li).join("")}</ol></section>`);
    const tocBlock = `<nav class="book-toc" aria-label="${esc(ui.toc)}">${sections.join("\n")}</nav>\n`;
    r.body = r.body.includes("<!--CONTENTS-->") ? r.body.replace("<!--CONTENTS-->", tocBlock) : r.body + `<h2 id="contents" class="unnumbered">${esc(ui.contents)}</h2>${tocBlock}`;
    // `<!--UPDATED-->`: a link to the changelog page, with the date of its first entry.
    if (r.body.includes("<!--UPDATED-->")) r.body = r.body.replace(/(?:<p>)?<!--UPDATED-->(?:<\/p>)?/, updatedLine(ed, home));
    // The series the book belongs to, in full, closes the landing page.
    const series = t?.series ?? config.series;
    if (series) r.body += seriesBlock(series, ui);
  }

  // The bibliography page lists every cited work with links to where it is cited.
  const biblio = book.back.find((b) => /bibliography\.html$/.test(b.href));
  if (biblio) {
    const r = rendered.get(biblio.href)!;
    const keys = [...citedIn.keys()].filter((k) => bib.has(k)).sort(byAuthor);
    const item = (k: string) => {
      const seen = new Set<string>();
      const where = (citedIn.get(k) ?? []).filter((c) => { const id = `${c.href}#${c.sec}`; if (seen.has(id)) return false; seen.add(id); return true; })
        .map((c) => { const pg = book.pages.find((x) => x.href === c.href)!; const lab = c.num ? `§${c.num}` : pg.num ? ui.chapterShort(pg.num) : stripTags(titles.get(pg.href) ?? ""); return `<a href="@@ROOT@@${esc(c.href)}${c.sec ? `#${esc(c.sec)}` : ""}">${esc(lab)}</a>`; }).join(" ");
      return `<li id="ref-${esc(k)}">${entryHtml(bib.get(k)!, labelsByKey.get(k), lang)} <span class="ref-back">${where}</span></li>`;
    };
    // Grouped by first letter, with a jump bar and a filter box.
    const letter = (k: string) => { const c = labelsByKey.get(k)!.authors.normalize("NFKD").replace(/[^A-Za-z]/g, "")[0]?.toUpperCase(); return c ?? "#"; };
    const groups = new Map<string, string[]>();
    for (const k of keys) groups.set(letter(k), [...(groups.get(letter(k)) ?? []), k]);
    const letters = [...groups.keys()].sort();
    const az = letters.map((l) => `<a href="#bib-${l}">${l}</a>`).join("");
    const lists = letters.map((l) => `<section class="bib-group"><h2 id="bib-${l}" class="unnumbered bib-letter">${l}</h2><ol class="ref-list ref-list-all">\n${groups.get(l)!.map(item).join("\n")}\n</ol></section>`).join("\n");
    r.body += `<div class="bib-tools"><input class="bib-filter" type="search" placeholder="${esc(ui.filterBib(keys.length))}" aria-label="${esc(ui.filterBibLabel)}"><nav class="bib-az" aria-label="${esc(ui.jumpToLetter)}">${az}</nav><span class="bib-count" aria-live="polite"></span></div>\n${lists}\n`;
  }

  errors.push(...parsed.flatMap((x) => x.env.errors));
  return ed;
}

// The line on the landing page that leads to the changelog, a page of the
// edition called changelog.md whose entries are `## <date>` headings, the
// latest first. The line carries the date of the first entry, so it cannot
// fall behind the page.
function updatedLine(ed: Edition, home: Page): string {
  const log = ed.book.pages.find((p) => /(^|\/)changelog\.html$/.test(p.href));
  if (!log) { ed.errors.push(`${home.file}: <!--UPDATED--> needs a page changelog.md in the edition`); return ""; }
  const first = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(ed.rendered.get(log.href)!.body)?.[1] ?? "";
  const date = (log.untranslated || ed.lang === "en" ? /[A-Z][a-z]+ \d{1,2}, \d{4}/ : /\d{4} 年 \d{1,2} 月 \d{1,2} 日/).exec(stripTags(first))?.[0];
  if (!date) { ed.errors.push(`${log.file}: the first ## heading must open with the date of the latest update`); return ""; }
  return `<p class="book-updated"><a href="@@ROOT@@${esc(log.href)}"><span class="bu-name">${ed.titles.get(log.href)}</span><span class="bu-date">${esc(UI[ed.lang].updated(date))}</span></a></p>`;
}

// Write one edition's pages and its search index. `alt` maps a page's path
// to the same page in the other edition, when that edition has it, and says
// whether it is translated there.
function writeEdition(ed: Edition, version: string, alt: (href: string) => { href: string; translated: boolean } | undefined, ctx: BuildCtx) {
  const { book, md, rendered, titles } = ed;
  const { config, out: OUT } = ctx;
  const hooks = config.hookList;
  const ui = UI[ed.lang];
  const t = translationOf(config, ed.lang);
  const site = t?.series ? { ...siteOptions(config), series: t.series } : siteOptions(config);
  const order = book.pages;
  const search: Array<{ h: string; t: string; s: string; x: string }> = [];
  const write = (p: Page, html: string) => {
    const depth = p.href.split("/").length - 1;
    const root = depth ? "../".repeat(depth) : "./";
    const out = join(OUT, p.href);
    mkdirSync(dirname(out), { recursive: true });
    // Hook `html`: the whole page before its root and version are filled in.
    writeFileSync(out, hooks.reduce((s, h) => h.html ? h.html(s, p, ed) : s, html).replaceAll("@@ROOT@@", root).replaceAll("@@VERSION@@", version));
  };
  order.forEach((p, i) => {
    const r = rendered.get(p.href)!;
    const toc = r.env.toc.map((t) => ({ level: t.level, id: t.id, num: t.num, html: t.inline ? md.renderer.renderInline(t.inline.children, md.options, r.env) : t.id === "references" ? esc(ui.references) : esc(ui.chaptersInPart) }));
    const label = (q: Page) => ui.pagerLabel(q.kind, q.num, titles.get(q.href) ?? "", q.kind === "part" ? q.num : q.part?.num);
    // The same page in the other language: declared as an alternate where both
    // pages are in their own language. A book with editions shows its language
    // button there only; a book of plain notes on every page the other edition has.
    const other = alt(p.href);
    const both = !p.untranslated && other?.translated ? other.href : undefined;
    write(p, shell({
      book, page: p, title: stripTags(titles.get(p.href) ?? ""), titleHtml: titles.get(p.href) ?? "", body: r.body, toc,
      prev: i > 0 ? { href: order[i - 1].href, label: label(order[i - 1]) } : undefined,
      next: i < order.length - 1 ? { href: order[i + 1].href, label: label(order[i + 1]) } : undefined,
      chapterTitles: titles, description: p.meta.synopsis, alt: book.plain ? other?.href : both, alternate: both, untranslated: p.untranslated, site,
    }));
    // Search records: one per h2/h3 section.
    const pageTitle = stripTags(titles.get(p.href) ?? "");
    const chunks = r.body.split(/(?=<h[23] id=")/);
    for (const c of chunks) {
      const m = /^<h([23]) id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/.exec(c);
      const text = stripTags(c.replace(/<details class="sec-refs">[\s\S]*?<\/details>/g, "").replace(/<section class="brief"[\s\S]*?<\/section>/g, "").replace(/<figure[\s\S]*?<\/figure>/g, "")).slice(0, 700);
      search.push({ h: p.href + (m ? `#${m[2]}` : ""), t: pageTitle, s: m ? stripTags(m[3]).replace(/#$/, "").trim() : "", x: text });
    }
  });
  // The source files the pages link to, each as a page, and the files beside
  // the pages (images) at the same place in the site.
  if (ed.links) {
    const o = typeof config.sources === "object" ? config.sources : {};
    for (const s of [...ed.links.sources.values()].sort((a, b) => a.path.localeCompare(b.path))) {
      const src = renderSource(s, ui, { repo: book.repo, branch: o.branch ?? "main", path: o.path, titles });
      write(src.page, shell({ book, page: src.page, title: src.title, titleHtml: esc(src.title), body: src.body, toc: [], chapterTitles: titles, site }));
      search.push({ h: s.href, t: s.path, s: "", x: "" });
    }
    for (const [from, to] of ed.links.assets) {
      mkdirSync(dirname(join(OUT, to)), { recursive: true });
      cpSync(from, join(OUT, to));
    }
  }
  writeFileSync(`${OUT}/assets/search-${ed.lang}.json`, JSON.stringify(search));
  if (!book.plain && existsSync(`${ed.lang}/images`)) cpSync(`${ed.lang}/images`, `${OUT}/${ed.lang}/images`, { recursive: true });
}

// The page script's second part: the three-state theme switch of the site
// header and the figure zoom. A book that asks for neither does not get it.
const siteScript = (config: ResolvedConfig) => !!config.header || !!config.images?.zoom;

// What the page shell is told. A logo or a mark is read from its file once,
// as markup that takes the color of the text around it.
let shellOptions: SiteOptions | undefined;
function siteOptions(config: ResolvedConfig): SiteOptions {
  if (shellOptions) return shellOptions;
  const mark = (file: string, id: string, cls: string) => {
    try { return inkSvg(readFileSync(file, "utf8"), { id, cls }); } catch (e) { throw new Error(`${file}: ${(e as Error).message}`); }
  };
  const footer = config.footer?.org?.mark ? { ...config.footer, org: { ...config.footer.org, mark: mark(config.footer.org.mark, "om", "org-mark") } } : config.footer;
  const header = config.header ? { ...config.header, logo: config.header.logo ? mark(config.header.logo, "bl", "brand-logo") : undefined } : undefined;
  const sources = typeof config.sources === "object" ? config.sources : {};
  return shellOptions = {
    canonical: config.canonical, fonts: config.fonts, footer,
    ...(header ? { header } : {}), ...(config.series ? { series: config.series } : {}),
    ...(siteScript(config) ? { script: true } : {}), github: { branch: sources.branch, path: sources.path },
  };
}

// The stylesheet: the book's own file as it is, or the engine's with the
// book's theme tokens and the styles of its own features after it. A book of
// plain notes built with its translation (`both`) also gets the rules of its
// fuller header.
function stylesheet(config: ResolvedConfig, both: boolean): string | Buffer {
  if (config.stylesheet) return readFileSync(config.stylesheet);
  const translated = config.content !== undefined && both ? readFileSync(join(KIT, "styles/translation.css"), "utf8") : "";
  return readFileSync(join(KIT, "styles/book.css"), "utf8") + translated + themeCss(config.theme) + (config.css ?? []).map((f) => `\n/* ${f} */\n${readFileSync(f, "utf8")}`).join("");
}

// The engine's part of the page script, under names that do not depend on
// where the engine is checked out. esbuild mixes each module's path, as seen
// from the working directory, into the hash in a chunk's file name; the
// engine sits beside the book, or three levels up from a snapshot of it, so
// the same sources would get other file names from one place to the next.
// Here every engine module is named by its place in the engine
// (bookkit:figures/lib/svg.ts), wherever that is on disk. The book's own
// modules keep their paths from the book's root, which is the working
// directory, also for a book that sits inside the engine's checkout (the
// example, the tests' books).
//
// A book that moved onto bookkit may ask for the names its own copy of the
// engine gave (config key `engineAt`: "src" names figures/lib/svg.ts as
// src/figures/lib/svg.ts, a file of the book). Its chunks then keep the file
// names they had, and the site is the same byte for byte.
function engineModules(at: string | undefined): esbuild.Plugin {
  const kit = realpathSync(KIT);
  const book = realpathSync(".");
  const mounted = new Map<string, string>(); // the path esbuild is told -> the engine's file
  return {
    name: "engine-modules",
    setup(b) {
      b.onResolve({ filter: /.*/ }, async (a) => {
        if (a.pluginData?.resolving || a.path.startsWith("virtual:")) return undefined;
        const r = await b.resolve(a.path, { resolveDir: a.resolveDir, kind: a.kind, importer: a.importer, pluginData: { resolving: true } });
        if (r.errors.length || r.namespace !== "file" || !r.path.startsWith(kit + sep) || r.path.startsWith(book + sep) || r.path.includes(`${sep}node_modules${sep}`)) return undefined;
        const name = relative(kit, r.path);
        if (at === undefined) return { path: name.split(sep).join("/"), namespace: "bookkit" };
        const as = join(book, at, name);
        if (existsSync(as)) return { errors: [{ text: `engineAt: "${at}" names the engine's ${name} as ${relative(book, as)}, and the book has a file of its own there; remove it, or drop engineAt from book.config.ts` }] };
        mounted.set(as, r.path);
        return { path: as };
      });
      b.onLoad({ filter: /.*/, namespace: "bookkit" }, (a) => {
        const file = join(kit, a.path);
        return { contents: readFileSync(file, "utf8"), loader: "ts", resolveDir: dirname(file) };
      });
      if (at !== undefined) b.onLoad({ filter: /.*/, namespace: "file" }, (a) => {
        const file = mounted.get(a.path);
        return file ? { contents: readFileSync(file, "utf8"), loader: "ts", resolveDir: dirname(file) } : undefined;
      });
    },
  };
}

export async function build(argv: string[]): Promise<void> {
  const t0 = performance.now();
  const config = await loadConfig();
  const has = (f: string) => argv.includes(f);
  const value = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
  // A flag nobody reads is a typo; say so instead of building without it.
  const known = new Set([...FLAGS, ...VALUED, ...(config.flags ?? [])]);
  for (let i = 0; i < argv.length; i++) {
    if (VALUED.includes(argv[i])) { i++; continue; }
    if (!known.has(argv[i])) throw new Error(`unknown option ${argv[i]} (known: ${[...known].join(", ")})`);
  }
  // --out <dir> builds elsewhere, so several people (or agents) can build and
  // check the book at the same time without deleting each other's output.
  const OUT = value("--out") ?? "_site";
  const lenient = has("--lenient");

  // The book is pinned to one state of this engine; anything else is refused
  // unless the developer says the checkout as it stands is what they want.
  if (!has("--any-bookkit") && !process.env.BOOKKIT_ANY) {
    const problem = pinProblem(config.bookkit);
    if (problem) throw new Error(problem);
  }

  extendUI(config.i18n);
  const bib = loadBibs(config.refs);
  const errors: string[] = [];
  const figures = config.figures ? await loadFigures(errors, config.figures) : new Map<string, AnyFigure>();
  const ctx: BuildCtx = { config, argv, out: OUT, errors, figures, has };
  const hooks: Hooks[] = config.hookList;
  // Hook `setup`: a book loads what its other hooks need.
  for (const h of hooks) await h.setup?.(ctx);
  // Every edition the config names; --only <lang> builds just one.
  const only = value("--only");
  const langs = config.editions.filter((l) => !only || l === only);
  if (!langs.length) throw new Error(only ? `no edition "${only}" (editions: ${config.editions.join(", ") || "none"})` : "nothing to build: no <lang>/book.yml, and book.config.ts names no content directory");
  const editions = langs.map((l) => renderEdition(l, bib, ctx));

  // Errors.
  errors.push(...editions.flatMap((e) => e.errors));
  if (errors.length) {
    console.error(`\n${errors.length} error(s):`);
    for (const e of [...new Set(errors)]) console.error("  " + e);
    if (!lenient) process.exit(1);
  }

  // Write pages.
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(`${OUT}/assets`, { recursive: true });
  const version = createHash("sha1").update(String(Date.now())).digest("hex").slice(0, 8);
  const pagesOf = (e: Edition, translatedOnly: boolean) => new Set(e.book.pages.filter((p) => !translatedOnly || !p.untranslated).map((p) => p.href));
  const translated = new Map(editions.map((e) => [e.lang, pagesOf(e, true)]));
  const present = new Map(editions.map((e) => [e.lang, pagesOf(e, false)]));
  for (const ed of editions) {
    const other = editions.find((e) => e.lang !== ed.lang);
    writeEdition(ed, version, (href) => {
      if (!other) return undefined;
      const h = baseOf(other.book) + href.slice(baseOf(ed.book).length);
      return present.get(other.lang)!.has(h) ? { href: h, translated: translated.get(other.lang)!.has(h) } : undefined;
    }, ctx);
  }
  const first = editions[0].book;
  if (config.cover) {
    const mod = await import(pathToFileURL(resolve(config.cover)).href) as { coverArt?: () => string };
    if (typeof mod.coverArt !== "function") throw new Error(`${config.cover} must export coverArt(): string`);
    writeFileSync(`${OUT}/assets/cover-art.svg`, mod.coverArt());
  }
  // A page that only sends the reader on, to `to` (relative to the page).
  const forward = (file: string, to: string, title: string) => writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${to}"><a href="${to}">${esc(title)}</a>\n`);
  // The site's root opens the edition in the reader's language, or, with one
  // edition, sends every reader to its landing page. A book of plain notes has
  // its pages at the root, and its landing page (or, without one, its first
  // page) is the root itself.
  const home = first.plain ? first.pages[0].href : `${first.lang}/index.html`;
  if (!first.plain && editions.length > 1) writeFileSync(`${OUT}/index.html`, rootPage(editions.map((e) => ({ lang: e.lang, title: e.book.title }))));
  else if (home !== "index.html") forward(`${OUT}/index.html`, home, first.title);
  // A translation of plain notes without a landing page: its directory forwards to its first page.
  for (const { book } of editions) {
    const base = book.plain?.base;
    if (base && !book.pages.some((p) => p.href === `${base}index.html`)) forward(`${OUT}/${base}index.html`, book.pages[0].href.slice(base.length), book.title);
  }
  // Hook `write`: files a book adds to the site.
  for (const h of hooks) await h.write?.(ctx, editions);

  // Assets. KaTeX comes from the engine's own dependencies, whatever the book has installed.
  const katex = dirname(createRequire(import.meta.url).resolve("katex/package.json"));
  cpSync(join(katex, "dist/katex.min.css"), `${OUT}/assets/katex/katex.min.css`);
  cpSync(join(katex, "dist/fonts"), `${OUT}/assets/katex/fonts`, { recursive: true });
  writeFileSync(`${OUT}/assets/book.css`, stylesheet(config, editions.length > 1));
  const favicon = [`${config.assets}/favicon.svg`, join(KIT, "styles/favicon.svg")].find((f) => existsSync(f));
  if (favicon) cpSync(favicon, `${OUT}/assets/favicon.svg`);
  for (const ed of editions) if (existsSync(`${config.assets}/og-${ed.lang}.png`)) cpSync(`${config.assets}/og-${ed.lang}.png`, `${OUT}/assets/og-${ed.lang}.png`);
  const virtual: NonNullable<Hooks["virtual"]> = {
    "figure-registry": () => ({ contents: config.figures ? registrySource(new Set(figures.keys()), config.figures) : "export const REGISTRY = {};\n", resolveDir: resolve(config.figures || ".") }),
    // A book without a part of its own in the page script (config key `client`) mounts nothing.
    "book-client": () => ({ contents: "export function mount() {}\n", resolveDir: resolve(".") }),
  };
  for (const h of hooks) Object.assign(virtual, h.virtual ?? {});
  const options: esbuild.BuildOptions = {
    entryPoints: { main: join(KIT, "client/main.ts"), ...(siteScript(config) ? { site: join(KIT, "client/site.ts") } : {}) },
    bundle: true,
    splitting: true,
    format: "esm",
    outdir: `${OUT}/assets`,
    chunkNames: "chunks/[name]-[hash]",
    minify: !has("--dev"),
    sourcemap: has("--dev") ? "inline" : false,
    target: "es2022",
    logLevel: "warning",
    plugins: [{
      name: "book-virtual",
      setup(b) {
        b.onResolve({ filter: /^virtual:/ }, (a) => {
          const name = a.path.slice("virtual:".length);
          // The book's part of the page script is the module itself, not a module that
          // passes it on: the script is then the same as if the engine imported it by path.
          if (name === "book-client" && config.client) return { path: resolve(config.client) };
          return virtual[name] ? { path: name, namespace: "virtual" } : { errors: [{ text: `no virtual module "${a.path}" (the build provides: ${Object.keys(virtual).join(", ")})` }] };
        });
        b.onLoad({ filter: /.*/, namespace: "virtual" }, (a) => ({ ...virtual[a.path](), loader: "ts" }));
      },
    }, engineModules(config.engineAt)],
  };
  // Hook `bundle`: a book changes how its page script is bundled.
  for (const h of hooks) h.bundle?.(options, ctx);
  await esbuild.build(options);

  for (const ed of editions) {
    const { book } = ed;
    const nCh = book.pages.filter((p) => p.kind === "chapter").length;
    const status = book.pages.reduce<Record<string, number>>((a, p) => { if (p.kind === "chapter") a[p.meta.status ?? "done"] = (a[p.meta.status ?? "done"] ?? 0) + 1; return a; }, {});
    const untr = book.pages.filter((p) => p.untranslated).length;
    const src = ed.links?.sources.size ? `, ${ed.links.sources.size} source files` : "";
    console.log(`built ${ed.lang}: ${book.pages.length} pages${nCh ? ` (${nCh} chapters: ${Object.entries(status).map(([k, v]) => `${v} ${k}`).join(", ")}${untr ? `; ${untr} pages not translated yet` : ""})` : untr ? ` (${untr} not translated yet)` : ""}, ${ed.labelsByKey.size} cited works${src}`);
  }
  console.log(`${figures.size} figure modules, in ${Math.round(performance.now() - t0)} ms -> ${relative(".", OUT)}/`);
}
