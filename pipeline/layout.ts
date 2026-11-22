// The page shell: header, the book's table of contents, the article, the
// page's own outline, and the pager. Every link is written root-relative with
// the @@ROOT@@ marker, which the build replaces by the right number of "../"
// for each page, so the site works from any path prefix (changkun.de/alignbook/,
// a local file server, a preview deploy).
//
// What the shell carries besides the book's own pages (the web font, the
// canonical link, the footer's year, license, and page-view counter) follows
// the book's config; the defaults are what the books on changkun.de use.

import type { Book, Page } from "./book.ts";
import { UI, partName } from "./i18n.ts";

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface SiteOptions {
  canonical?: boolean;
  fonts?: string | false;
  footer?: { year?: string; license?: { name: string; url: string } | false; stats?: boolean };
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
  let html = `<ol class="nav-list nav-front">${book.front.filter((p) => p.kind !== "index").map(chap).join("")}</ol>`;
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
<html lang="${book.lang}" data-page-kind="${esc(p.kind)}"${tocHtml ? "" : " data-no-toc"}>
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
<script>try{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
<script type="module" src="@@ROOT@@assets/main.js?v=@@VERSION@@"></script>
</head>
<body>
<a class="skip" href="#content">${esc(ui.skip)}</a>
<header class="topbar">
  <button class="menu-btn" type="button" aria-label="${esc(ui.toc)}" aria-controls="sidebar" aria-expanded="false"><span></span></button>
  <a class="brand" href="@@ROOT@@${esc(book.front[0]?.href ?? "")}">${esc(book.title)}</a>
  <div class="crumbs">${crumbs}</div>
  <div class="topbar-tools">
    <button class="search-btn" type="button" aria-label="${esc(ui.search)}"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
    ${s.alt ? `<a class="lang-btn" href="@@ROOT@@${esc(s.alt)}" hreflang="${book.lang === "en" ? "zh" : "en"}" title="${esc(ui.otherEdition.title)}">${esc(ui.otherEdition.label)}</a>` : ""}
    <button class="theme-btn" type="button" aria-label="${esc(ui.theme)}"><svg class="icon-moon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><svg class="icon-sun" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></g></svg></button>
  </div>
</header>
<div class="layout">
<nav id="sidebar" class="sidebar" aria-label="${esc(ui.bookContents)}">${sidebar(s)}</nav>
<main id="content" class="main">
<article class="article page-${esc(p.kind)}">
${status}
${s.body}
</article>
${pager}
<footer class="site-footer"><div>${esc(book.title)}${book.subtitle || !book.plain ? sep : ""}${esc(book.subtitle)} · © ${esc(site.footer?.year ?? "2026")} ${esc(book.author)}${license ? ` · <a href="${esc(license.url)}" rel="license">${esc(license.name)}</a>` : ""}</div><div>${footLinks}${stats}</div></footer>
</main>
${tocHtml}
</div>
<div class="search-panel" hidden><div class="search-box"><input type="search" placeholder="${esc(ui.search)}" aria-label="${esc(ui.search)}"><ol class="search-results"></ol></div></div>
</body>
</html>
`;
}
