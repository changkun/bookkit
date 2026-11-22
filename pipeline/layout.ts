// The page shell: header, the book's table of contents, the article, the
// page's own outline, and the pager. Every link is written root-relative with
// the @@ROOT@@ marker, which the build replaces by the right number of "../"
// for each page, so the site works from any path prefix (changkun.de/alignbook/,
// a local file server, a preview deploy).
//
// What the shell carries besides the book's own pages (the web font, the
// canonical link, the footer's year, license, and page-view counter) follows
// the book's config; the defaults are what the books on changkun.de use.
//
// A book of plain notes may ask for a site header (a logo, a link to the
// repository, a theme switch with three states), a footer with an author
// line, and a strip that places it in a series. Each is written only when
// the config asks; a book that does not ask gets the shell it always had.

import type { Book, Page } from "./book.ts";
import { UI, partName, type UI as Words } from "./i18n.ts";
import { githubUrl } from "./sources.ts";

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Series {
  name: string;
  note?: string;
  items: Array<{ title: string; url?: string; label?: string; note?: string; current?: boolean }>;
}

export interface SiteOptions {
  canonical?: boolean;
  fonts?: string | false;
  footer?: {
    year?: string; license?: { name: string; url: string } | false; stats?: boolean;
    author?: { name: string; url?: string }; // with org: the footer's author line
    org?: { name: string; url?: string; mark?: string }; // mark: SVG markup, drawn in the ink color
    source?: boolean; // a link to the page's source on GitHub; default true with a repo
  };
  // The site header: a logo (SVG markup) beside the name, a link to the
  // repository, the search, and a theme switch with three states.
  header?: { logo?: string; repo?: boolean };
  series?: Series;
  script?: boolean; // the page loads assets/site.js (the theme switch, the figure zoom)
  github?: { branch?: string; path?: string }; // where the book's files are in its repository
}

const INTER = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap";
const CC = { name: "CC BY-NC-SA 4.0", url: "https://creativecommons.org/licenses/by-nc-sa/4.0/" };

export interface Shell {
  book: Book;
  page: Page;
  title: string; // plain text title for <title>
  titleHtml: string; // rendered h1 content (for the sidebar and pager)
  body: string; // article HTML
  toc: Array<{ level: number; id: string; num: string; html: string }>;
  prev?: { href: string; label: string };
  next?: { href: string; label: string };
  chapterTitles: Map<string, string>; // href -> title html, for the sidebar
  description?: string;
  alt?: string; // href of the same page in the other edition, if it exists
  untranslated?: boolean; // a translated edition shows the original for this page
  site?: SiteOptions;
}

function sidebar(s: Shell): string {
  const { book, page } = s;
  const item = (p: Page, label: string) => {
    const cur = p.href === page.href ? ` aria-current="page"` : "";
    // Only unwritten chapters are marked; a mark on every draft is noise.
    const st = p.meta.status === "outline" ? `<span class="nav-status" title="not written yet"></span>` : "";
    return `<li><a href="@@ROOT@@${esc(p.href)}"${cur}>${label}${st}</a></li>`;
  };
  const chap = (p: Page) => item(p, `${p.num ? `<span class="nav-num">${esc(p.num)}</span>` : ""}<span class="nav-title">${s.chapterTitles.get(p.href) ?? esc(p.file)}</span>`);
  let html = `<ol class="nav-list nav-front">${book.front.filter((p) => p.kind !== "index" || book.plain?.home).map(chap).join("")}</ol>`;
  for (const part of book.parts) {
    const open = part.chapters.some((c) => c.href === page.href) || part.intro?.href === page.href;
    const name = `${esc(partName(book.lang, part.num))}${book.lang === "zh" ? "：" : ": "}${esc(part.title)}`;
    const head = part.intro
      ? `<a class="nav-part-link" href="@@ROOT@@${esc(part.intro.href)}"${part.intro.href === page.href ? ` aria-current="page"` : ""}>${name}</a>`
      : `<span class="nav-part-link">${name}</span>`;
    html += `<details class="nav-part"${open ? " open" : ""}><summary>${head}</summary><ol class="nav-list">${part.chapters.map(chap).join("")}</ol></details>`;
  }
  if (book.appendices.length) {
    const open = book.appendices.some((c) => c.href === page.href);
    html += `<details class="nav-part"${open ? " open" : ""}><summary><span class="nav-part-link">${esc(UI[book.lang].appendices)}</span></summary><ol class="nav-list">${book.appendices.map(chap).join("")}</ol></details>`;
  }
  if (book.back.length) html += `<ol class="nav-list nav-back">${book.back.map(chap).join("")}</ol>`;
  return html;
}

// A new GitHub issue, prefilled with the page it is about.
function issueUrl(book: Book, p: Page, title: string): string {
  const where = book.url ? `${book.url}${p.href}` : p.href;
  const t = `${book.lang === "zh" ? "[zh] " : ""}${title}: `;
  const body = `Page: ${where}\n\nWhat is wrong (a quote of the passage helps):\n\n`;
  return `${book.repo}/issues/new?title=${encodeURIComponent(t)}&body=${encodeURIComponent(body)}`;
}

export function page(s: Shell): string {
  const { book, page: p } = s;
  const ui = UI[book.lang];
  const tocHtml = s.toc.length && p.kind !== "index" && p.kind !== "part"
    ? `<nav class="toc" aria-label="${esc(ui.onThisPage)}"><div class="toc-head">${esc(ui.onThisPage)}</div><ol>${s.toc.map((t) => `<li class="toc-l${t.level}"><a href="#${esc(t.id)}">${t.num ? `<span class="toc-num">${esc(t.num)}</span> ` : ""}${t.html}</a></li>`).join("")}</ol></nav>`
    : "";
  const crumbs = p.part ? `<a href="@@ROOT@@${esc(p.part.intro?.href ?? p.href)}">${esc(partName(book.lang, p.part.num))}${book.lang === "zh" ? "：" : ": "}${esc(p.part.title)}</a>` : "";
  const note = p.meta.status ? ui.status[p.meta.status] : undefined;
  const status = (note ? `<p class="status-line status-${esc(p.meta.status!)}" role="note"><span class="status-pill">${esc(note[0])}</span> ${esc(note[1])}</p>` : "")
    + (s.untranslated ? `<p class="status-line status-untranslated" role="note">${esc(ui.untranslated)}</p>` : "");
  const pager = `<nav class="pager" aria-label="${esc(ui.chapterNav)}">${s.prev ? `<a class="pager-prev" href="@@ROOT@@${esc(s.prev.href)}"><span class="pager-dir" aria-hidden="true">←</span><span class="pager-label">${s.prev.label}</span></a>` : "<span></span>"}${s.next ? `<a class="pager-next" href="@@ROOT@@${esc(s.next.href)}"><span class="pager-label">${s.next.label}</span><span class="pager-dir" aria-hidden="true">→</span></a>` : "<span></span>"}</nav>`;
  const desc = s.description ?? book.subtitle;
  const site = s.site ?? {};
  const sep = book.lang === "zh" ? "：" : ": ";
  // The address goes into the page as the config writes it (an & stays an &).
  const fontUrl = site.fonts === undefined ? INTER : site.fonts;
  const fonts = !fontUrl ? "" : `${/^https:\/\/fonts\.googleapis\.com\//.test(fontUrl) ? `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
` : ""}<link rel="stylesheet" href="${fontUrl}">
`;
  const license = site.footer?.license === undefined ? CC : site.footer.license;
  const biblio = book.back.find((b) => /bibliography/.test(b.href));
  const footLinks = [
    // A book of plain notes has no bibliography page to link.
    biblio || !book.plain ? `<a href="@@ROOT@@${esc(biblio?.href ?? "")}">${esc(ui.bibliography)}</a>` : "",
    book.repo ? `<a href="${esc(book.repo)}">${esc(ui.source)}</a> · <a href="${esc(issueUrl(book, p, s.title))}">${esc(ui.reportIssue)}</a>` : "",
  ].filter(Boolean).join(" · ");
  const stats = site.footer?.stats === false ? "" : `<span class="page-stat">${footLinks ? " · " : ""}PV/UV <span id="urlstat-page-pv"></span>/<span id="urlstat-page-uv"></span></span>`;
  return `<!doctype html>
<html lang="${book.lang}" data-page-kind="${esc(p.kind)}"${tocHtml ? "" : " data-no-toc"}${site.header ? ` data-theme="light"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(s.title)}${p.kind === "index" ? "" : ` · ${esc(book.title)}`}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(s.title)}">
<meta property="og:description" content="${esc(desc)}">
${book.url ? `<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(book.title)}">
<meta property="og:locale" content="${book.lang === "zh" ? "zh_CN" : "en_US"}">
<meta property="og:url" content="${esc(book.url + p.href.replace(/index\.html$/, ""))}">
${site.canonical === false ? "" : `<link rel="canonical" href="${esc(book.url + p.href.replace(/index\.html$/, ""))}">
`}<meta property="og:image" content="${esc(`${book.url}assets/og-${book.lang}.png`)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(`${book.title}${book.subtitle || !book.plain ? sep : ""}${book.subtitle}`)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(`${book.url}assets/og-${book.lang}.png`)}">
${s.alt ? `<link rel="alternate" hreflang="${book.lang === "en" ? "zh" : "en"}" href="${esc(book.url + s.alt)}">` : ""}` : ""}
<meta name="author" content="${esc(book.author)}">
<link rel="icon" href="@@ROOT@@assets/favicon.svg" type="image/svg+xml">
${fonts}<link rel="stylesheet" href="@@ROOT@@assets/katex/katex.min.css">
<link rel="stylesheet" href="@@ROOT@@assets/book.css?v=@@VERSION@@">
${site.header ? THEME_SCRIPT : `<script>try{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch(e){}</script>`}
<script type="module" src="@@ROOT@@assets/main.js?v=@@VERSION@@"></script>${site.script ? `\n<script type="module" src="@@ROOT@@assets/site.js?v=@@VERSION@@"></script>` : ""}
</head>
<body>
<a class="skip" href="#content">${esc(ui.skip)}</a>
${site.header ? siteHeader(s, ui) : `<header class="topbar">
  <button class="menu-btn" type="button" aria-label="${esc(ui.toc)}" aria-controls="sidebar" aria-expanded="false"><span></span></button>
  <a class="brand" href="@@ROOT@@${esc(book.front[0]?.href ?? "")}">${esc(book.title)}</a>
  <div class="crumbs">${crumbs}</div>
  <div class="topbar-tools">
    <button class="search-btn" type="button" aria-label="${esc(ui.search)}"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
    ${s.alt ? `<a class="lang-btn" href="@@ROOT@@${esc(s.alt)}" hreflang="${book.lang === "en" ? "zh" : "en"}" title="${esc(ui.otherEdition.title)}">${esc(ui.otherEdition.label)}</a>` : ""}
    <button class="theme-btn" type="button" aria-label="${esc(ui.theme)}"><svg class="icon-moon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><svg class="icon-sun" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></g></svg></button>
  </div>
</header>`}
<div class="layout">
<nav id="sidebar" class="sidebar" aria-label="${esc(ui.bookContents)}">${sidebar(s)}</nav>
<main id="content" class="main">
<article class="article page-${esc(p.kind)}">
${status}
${s.body}
</article>
${pager}
${site.footer?.author || site.footer?.org ? siteFooter(s, ui, license) : `<footer class="site-footer"><div>${esc(book.title)}${book.subtitle || !book.plain ? sep : ""}${esc(book.subtitle)}${license ? ` · © ${esc(site.footer?.year ?? "2026")} ${esc(book.author)} · <a href="${esc(license.url)}" rel="license">${esc(license.name)}</a>` : ""}</div><div>${footLinks}${stats}</div></footer>`}${site.series && p.kind !== "index" ? `\n${seriesStrip(site.series, ui)}` : ""}
</main>
${tocHtml}
</div>
<div class="search-panel" hidden><div class="search-box"><input type="search" placeholder="${esc(ui.search)}" aria-label="${esc(ui.search)}"><ol class="search-results"></ol></div></div>
</body>
</html>
`;
}

// ---- The site header and footer of a book of plain notes -----------------------

const ICON = {
  search: `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  github: `<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>`,
  light: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></g></svg>`,
  dark: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
  system: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></g></svg>`,
};

// The theme a page opens in: the reader's last choice, or light. "theme" is
// the key the other pages of changkun.de share, and holds "light" or "dark"
// only: their switch has two states and would read anything else as light.
// To follow the system is this header's own state, kept under a key of its
// own and only while "theme" is unset (client/theme.ts).
const THEME_SCRIPT = `<script>try{var s=localStorage,t=s.getItem("theme")||(s.getItem("theme-system")?"system":"light");document.documentElement.dataset.theme=t==="dark"||t==="system"?t:"light"}catch(e){}</script>`;

function siteHeader(s: Shell, ui: Words): string {
  const { book } = s;
  const h = s.site!.header!;
  const theme = (v: "light" | "dark" | "system") => `<button type="button" data-theme-set="${v}" aria-pressed="${v === "light"}" aria-label="${esc(ui.site[v])}" title="${esc(ui.site[v])}">${ICON[v]}</button>`;
  return `<header class="topbar topbar-site">
  <button class="menu-btn" type="button" aria-label="${esc(ui.toc)}" aria-controls="sidebar" aria-expanded="false"><span></span></button>
  <a class="brand" href="@@ROOT@@${esc(book.front[0]?.href ?? "")}">${h.logo ?? ""}<span class="brand-name">${esc(book.title)}</span></a>
  <div class="topbar-tools">
    ${book.repo && h.repo !== false ? `<a class="repo-btn" href="${esc(book.repo)}" aria-label="${esc(ui.site.repo)}" title="${esc(ui.site.repo)}">${ICON.github}</a>` : ""}
    <button class="search-btn" type="button" aria-label="${esc(ui.search)}" title="${esc(ui.search)}">${ICON.search}</button>
    ${s.alt ? `<a class="lang-btn" href="@@ROOT@@${esc(s.alt)}" hreflang="${book.lang === "en" ? "zh" : "en"}" title="${esc(ui.otherEdition.title)}">${esc(ui.otherEdition.label)}</a>` : ""}
    <div class="theme-switch" role="group" aria-label="${esc(ui.site.themeLabel)}">${theme("light")}${theme("dark")}${theme("system")}</div>
  </div>
</header>`;
}

// The author line, the page's own links, and nothing about copyright unless
// the book names a license.
function siteFooter(s: Shell, ui: Words, license: { name: string; url: string } | false): string {
  const { book, page: p } = s;
  const f = s.site!.footer!;
  const link = (name: string, url: string | undefined, cls = "", lead = "") => url ? `<a${cls ? ` class="${cls}"` : ""} href="${esc(url)}">${lead}${esc(name)}</a>` : `<span${cls ? ` class="${cls}"` : ""}>${lead}${esc(name)}</span>`;
  const by = [
    f.author ? link(f.author.name, f.author.url, "foot-author") : "",
    f.org ? link(f.org.name, f.org.url, "foot-org", f.org.mark ?? "") : "",
    license ? `© ${esc(f.year ?? "2026")} ${esc(f.author?.name ?? book.author)} · <a href="${esc(license.url)}" rel="license">${esc(license.name)}</a>` : "",
  ].filter(Boolean).join(" · ");
  const biblio = book.back.find((b) => /bibliography/.test(b.href));
  // A page written from a file links to that file; the gallery has none.
  const fromFile = book.repo && f.source !== false && !p.file.startsWith("(");
  const links = [
    biblio ? `<a href="@@ROOT@@${esc(biblio.href)}">${esc(ui.bibliography)}</a>` : "",
    fromFile ? `<a href="${esc(githubUrl({ repo: book.repo, ...s.site!.github }, "blob", p.file))}">${esc(ui.site.pageSource)}</a>` : "",
    book.repo ? `<a href="${esc(issueUrl(book, p, s.title))}">${esc(ui.reportIssue)}</a>` : "",
  ].filter(Boolean).join(" · ");
  const stats = f.stats === false ? "" : `<span class="page-stat">${links ? " · " : ""}PV/UV <span id="urlstat-page-pv"></span>/<span id="urlstat-page-uv"></span></span>`;
  return `<footer class="site-footer site-footer-by"><div class="foot-by">${by}</div><div class="foot-links">${links}${stats}</div></footer>`;
}

const seriesItem = (it: Series["items"][number], withNote: boolean) => {
  const label = it.label ? `<span class="series-label">${esc(it.label)}</span>` : "";
  const note = withNote && it.note ? `<span class="series-item-note">${esc(it.note)}</span>` : "";
  // The current item is where the reader is: marked, and not a link.
  return it.current || !it.url
    ? `<li${it.current ? ` class="series-current" aria-current="true"` : ""}><span class="series-item">${label}<span class="series-title">${esc(it.title)}</span></span>${note}</li>`
    : `<li><a class="series-item" href="${esc(it.url)}">${label}<span class="series-title">${esc(it.title)}</span></a>${note}</li>`;
};

// The series, compact, under every page's footer.
function seriesStrip(series: Series, ui: Words): string {
  return `<nav class="series series-strip" aria-label="${esc(ui.site.series(series.name))}"><span class="series-name">${esc(series.name)}</span><ol>${series.items.map((it) => seriesItem(it, false)).join("")}</ol></nav>`;
}

// The series in full, at the end of the landing page.
export function seriesBlock(series: Series, ui: Words): string {
  return `<section class="series series-block" aria-label="${esc(ui.site.series(series.name))}"><h2 id="series" class="unnumbered">${esc(series.name)}</h2>${series.note ? `<p class="series-note">${esc(series.note)}</p>` : ""}<ol>${series.items.map((it) => seriesItem(it, true)).join("")}</ol></section>\n`;
}
