// Links from a page to files. A book that sets `sources` in its config has
// every relative link of its pages resolved against the repository:
//
//   [next](02-probe.md)                another page of the book: its address
//   ![plot](figures/read.svg)          a file beside the pages: copied to the site
//   [patch.py](../scripts/patch.py)    a file outside the content directory: a
//                                      page of the site that shows the file,
//                                      highlighted, with a link to it on GitHub
//   [runs](../runs/read/)              a directory: its address in the
//                                      repository on GitHub when the book
//                                      asks for that, otherwise an error
//   [gone](../scripts/gone.py)         a file that is not there: an error
//
// A book may also ask for its figures to be more than <img>: a paragraph that
// holds one image becomes a <figure>, an SVG is placed into the page as markup
// (pipeline/svg.ts) so the page's theme reaches it, the alt text can show as
// a caption, and the figure can open large (client/zoom.ts).
//
// Links with a scheme, links to an anchor, and site-absolute links are left
// alone. Books that do not set `sources` keep every link as written.

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, relative, resolve, sep } from "node:path";
import hljsCore from "highlight.js/lib/core";
import python from "highlight.js/lib/languages/python";
import typescript from "highlight.js/lib/languages/typescript";
import javascript from "highlight.js/lib/languages/javascript";
import bash from "highlight.js/lib/languages/bash";
import yamlLang from "highlight.js/lib/languages/yaml";
import json from "highlight.js/lib/languages/json";
import ini from "highlight.js/lib/languages/ini";
import markdownLang from "highlight.js/lib/languages/markdown";
import makefile from "highlight.js/lib/languages/makefile";
import go from "highlight.js/lib/languages/go";
import rust from "highlight.js/lib/languages/rust";
import cpp from "highlight.js/lib/languages/cpp";
import css from "highlight.js/lib/languages/css";
import xml from "highlight.js/lib/languages/xml";
import type { Book, Page } from "./book.ts";
import type { ChapterEnv, LinkResolver } from "./markdown.ts";
import type { UI } from "./i18n.ts";
import { inlineSvg } from "./svg.ts";

// A highlighter of its own: the one the Markdown fences use knows fewer
// languages, and a fence that is plain today must stay plain.
const hljs = hljsCore.newInstance();
for (const [name, lang] of Object.entries({ python, typescript, javascript, bash, yaml: yamlLang, json, ini, markdown: markdownLang, makefile, go, rust, cpp, css, xml })) hljs.registerLanguage(name, lang);

const BY_EXT: Record<string, string> = {
  ".py": "python", ".ts": "typescript", ".mts": "typescript", ".tsx": "typescript", ".js": "javascript", ".mjs": "javascript", ".jsx": "javascript",
  ".sh": "bash", ".bash": "bash", ".zsh": "bash", ".yml": "yaml", ".yaml": "yaml", ".json": "json", ".toml": "ini", ".ini": "ini", ".cfg": "ini",
  ".md": "markdown", ".mk": "makefile", ".go": "go", ".rs": "rust", ".c": "cpp", ".h": "cpp", ".cc": "cpp", ".cpp": "cpp", ".hpp": "cpp",
  ".css": "css", ".html": "xml", ".xml": "xml", ".svg": "xml",
};
const BY_NAME: Record<string, string> = { Makefile: "makefile", Dockerfile: "bash" };

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const posix = (p: string) => p.split(sep).join("/");

export interface SourceFile {
  path: string; // from the repository root, "scripts/patch.py"
  href: string; // the page that shows it, "src/scripts/patch.py.html"
  from: Set<string>; // hrefs of the pages that link to it
}

export interface Links {
  resolver: LinkResolver;
  sources: Map<string, SourceFile>; // by path
  assets: Map<string, string>; // files to copy: source path -> path in the site
}

export interface LinkOptions {
  // A link to a directory leads to it on GitHub (needs the book's repo).
  directories?: boolean;
  repo?: string;
  branch?: string;
  path?: string; // the book's own directory inside its repository
  // What a paragraph holding one image becomes; unset, it stays an <img> in a <p>.
  images?: { inline?: boolean; captions?: boolean; zoom?: boolean };
  ui?: UI;
  // A book of plain notes with translations. `pages`: the pages of this edition by
  // the files they are written in, and of the other editions by theirs (book.ts,
  // plainPageFiles); `fallback`, for a translation: its pages by the original's
  // files, for the links of a page that is still the original's text. `original`:
  // where the original's pages are, and where they are written; a file beside them,
  // or elsewhere in the repository, is shared with the original, not copied again.
  editions?: {
    pages: { own: Map<string, string>; other: Map<string, string>; fallback?: Map<string, string> };
    original?: { content: string; base: string };
  };
}

// Where a file of the book is on GitHub: "blob" for a file, "tree" for a directory.
export function githubUrl(o: { repo?: string; branch?: string; path?: string }, kind: "blob" | "tree", rel: string): string {
  const parts = [...(o.path ? o.path.split("/").filter(Boolean) : []), ...rel.split("/").filter(Boolean)];
  return `${(o.repo ?? "").replace(/\/$/, "")}/${kind}/${o.branch ?? "main"}/${parts.map(encodeURIComponent).join("/")}`;
}

// The resolver for one edition. `base` is where the edition's pages are
// written ("" for a book of plain notes, "zh/" for its translation, "en/" for
// an edition); `content` is the directory its Markdown lives in.
export function createLinks(book: Book, content: string, base: string, o: LinkOptions = {}): Links {
  const sources = new Map<string, SourceFile>();
  const assets = new Map<string, string>();
  const root = resolve(".");
  const dir = resolve(content);
  const pages = new Map(book.pages.map((p) => [resolve(p.file), p.href]));
  // With translations: a link from a page leads to the page of the file it names,
  // in the edition that file belongs to; a page still read from the original's
  // file links as the original does, to the pages of its own edition.
  const ed = o.editions;
  const byPath = (m: Map<string, string> | undefined) => new Map([...(m ?? [])].map(([f, h]) => [resolve(f), h]));
  const own = byPath(ed?.pages.own), other = byPath(ed?.pages.other), fallback = byPath(ed?.pages.fallback);
  const untranslated = new Set(book.pages.filter((p) => p.untranslated).map((p) => p.href));
  const pageAt = (file: string, env: ChapterEnv) => !ed ? pages.get(file)
    : own.get(file) ?? (untranslated.has(env.ch.href) ? fallback.get(file) : undefined) ?? other.get(file);
  const shared = ed?.original ? { dir: resolve(ed.original.content), base: ed.original.base } : { dir, base };

  // What a relative address names: its path from the repository root, and its fragment.
  const target = (href: string, env: ChapterEnv): { abs: string; rel: string; hash: string } | undefined => {
    if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#") || href.startsWith("/") || href.startsWith("@@ROOT@@")) return undefined;
    const i = href.search(/[?#]/);
    const hash = i < 0 ? "" : href.slice(i);
    let path = i < 0 ? href : href.slice(0, i);
    try { path = decodeURI(path); } catch { /* keep it as written */ }
    const abs = resolve(dirname(env.ch.file), path);
    return { abs, rel: posix(relative(root, abs)), hash: hash.startsWith("#") ? hash : "" };
  };
  const inside = (abs: string, of: string) => abs === of || abs.startsWith(of + sep);
  // A file beside the pages keeps its place relative to them; one elsewhere
  // in the repository (an image of the landing page) goes under files/. A
  // translation puts a file beside its own pages under its own directory, and
  // any other where the original puts it.
  const asset = (abs: string) => {
    const to = inside(abs, dir) ? base + posix(relative(dir, abs)) : shared.base + (inside(abs, shared.dir) ? posix(relative(shared.dir, abs)) : `files/${posix(relative(root, abs))}`);
    assets.set(abs, to);
    return to;
  };
  const missing = (href: string, env: ChapterEnv, why: string) => { env.errors.push(`${env.ch.file}: link to ${href}: ${why}`); return undefined; };

  const resolver: LinkResolver = {
    link(href, env) {
      const t = target(href, env);
      if (!t) return undefined;
      const page = pageAt(t.abs, env);
      if (page) return `@@ROOT@@${page}${t.hash}`;
      if (!inside(t.abs, root)) return missing(href, env, "it leaves the repository");
      if (!existsSync(t.abs)) return missing(href, env, "no such file");
      if (statSync(t.abs).isDirectory()) {
        if (o.directories && o.repo) return githubUrl(o, "tree", t.rel);
        return missing(href, env, o.directories ? "it is a directory, and the book has no repo to find it in" : "it is a directory, and only a file can be shown; link a file in it, or set sources.directories to send such links to GitHub");
      }
      if (inside(t.abs, dir) || inside(t.abs, shared.dir)) return `@@ROOT@@${asset(t.abs)}${t.hash}`;
      let s = sources.get(t.rel);
      if (!s) sources.set(t.rel, s = { path: t.rel, href: `${base}src/${t.rel}.html`, from: new Set() });
      s.from.add(env.ch.href);
      return `@@ROOT@@${s.href}${t.hash}`;
    },
    image(src, env) {
      const t = target(src, env);
      if (!t) return undefined;
      if (!existsSync(t.abs) || statSync(t.abs).isDirectory()) return missing(src, env, "no such image");
      if (!inside(t.abs, root)) return missing(src, env, "the image is outside the repository");
      return `@@ROOT@@${asset(t.abs)}`;
    },
  };
  if (o.images) {
    const { inline, captions, zoom } = o.images;
    // A paragraph that is one image: a figure. An SVG goes into the page as
    // markup; anything else stays an <img>. What cannot be read is left to
    // `image`, which reports it.
    resolver.figure = (src, alt, env) => {
      const t = target(src, env);
      if (!t || !existsSync(t.abs) || statSync(t.abs).isDirectory() || !inside(t.abs, root)) return undefined;
      const n = (env.counters.svg = (env.counters.svg ?? 0) + 1);
      const svg = inline && /\.svg$/i.test(t.abs) ? inlineSvg(readFileSync(t.abs, "utf8"), { id: `s${n}`, label: alt }) : undefined;
      const picture = svg ?? `<img src="@@ROOT@@${esc(asset(t.abs))}" alt="${esc(alt)}" loading="lazy">`;
      const caption = captions && alt ? `<figcaption>${esc(alt)}</figcaption>` : "";
      const open = zoom ? `<button type="button" class="note-fig-open" aria-haspopup="dialog" title="${esc(o.ui?.zoom.open ?? "")}">${picture}</button>` : picture;
      return `<figure class="note-fig">${open}${caption}</figure>\n`;
    };
  }
  return { resolver, sources, assets };
}

export function sourceLanguage(path: string): string | undefined {
  const name = path.split("/").pop() ?? "";
  return BY_NAME[name] ?? BY_EXT[extname(name).toLowerCase()];
}

// highlight.js closes and reopens nothing at line ends, so a span that covers
// several lines (a docstring) is split here: every line gets the spans open at
// its start, and can then stand in an element of its own.
function splitLines(html: string): string[] {
  const out: string[] = [];
  const open: string[] = [];
  for (const line of html.split("\n")) {
    const start = open.join("");
    for (const m of line.matchAll(/<span[^>]*>|<\/span>/g)) { if (m[0] === "</span>") open.pop(); else open.push(m[0]); }
    out.push(start + line + "</span>".repeat(open.length));
  }
  return out;
}

// The page of one source file: where it is, a link to it on GitHub, and its
// lines, numbered, each with an id (#L12) so a link can point at one.
export function renderSource(s: SourceFile, ui: UI, o: { repo?: string; branch: string; path?: string; titles: Map<string, string> }): { page: Page; body: string; title: string } {
  const raw = readFileSync(s.path);
  const binary = raw.includes(0);
  const text = binary ? "" : raw.toString("utf8").replace(/\r\n/g, "\n").replace(/\n$/, "");
  const lang = sourceLanguage(s.path);
  const html = lang ? hljs.highlight(text, { language: lang, ignoreIllegals: true }).value : esc(text);
  const lines = binary ? [] : splitLines(html);
  const inRepo = [...(o.path ? o.path.split("/").filter(Boolean) : []), ...s.path.split("/")];
  const github = o.repo ? `${o.repo.replace(/\/$/, "")}/blob/${o.branch}/${inRepo.map(encodeURIComponent).join("/")}` : "";
  const from = [...s.from].map((h) => `<a href="@@ROOT@@${esc(h)}">${o.titles.get(h) ?? esc(h)}</a>`).join(", ");
  const meta = [
    binary ? "" : esc(ui.sourceFile.lines(lines.length)),
    github ? `<a class="source-out" href="${esc(github)}">${esc(ui.sourceFile.onGitHub)}</a>` : "",
    from ? `${esc(ui.sourceFile.linkedFrom)} ${from}` : "",
  ].filter(Boolean).join(" · ");
  const code = binary
    ? `<p class="source-binary">${esc(ui.sourceFile.binary)}</p>`
    : `<pre class="source-code"><code class="hljs${lang ? ` language-${lang}` : ""}">${lines.map((l, i) => `<span class="source-line" id="L${i + 1}"><a class="source-n" href="#L${i + 1}">${i + 1}</a>${l}\n</span>`).join("")}</code></pre>`;
  const body = `<h1 id="top" class="source-title"><code>${esc(s.path)}</code></h1>\n<p class="source-meta">${meta}</p>\n${code}\n`;
  const page: Page = { file: s.path, href: s.href, kind: "source", num: "", meta: {}, src: "" };
  return { page, body, title: s.path };
}

// Paths, as join and normalize write them on this platform, for the build.
export const sitePath = (out: string, href: string) => join(out, normalize(href));
