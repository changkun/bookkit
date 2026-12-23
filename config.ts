// What a book tells the engine. The structure of an edition stays in
// <lang>/book.yml (pipeline/book.ts); book.config.ts at the book's root holds
// everything the build would otherwise hard-code: where things live, which
// checks run, the stylesheet, the words the book changes, and the hooks for
// what only this book does (its films, its exercise scripts).
//
//   // book.config.ts
//   import { defineBook } from "bookkit/config.ts";
//   export default defineBook({ bookkit: "v0.1.0", stylesheet: "src/styles/book.css" });
//
// Every key is documented in README.md. All paths are relative to the book's
// root, which is the directory the build runs in.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import type { BuildOptions } from "esbuild";
import type { Book, Page } from "./pipeline/book.ts";
import type { Lang, UI } from "./pipeline/i18n.ts";
import type { ChapterEnv, Label } from "./pipeline/markdown.ts";
import type { ParsedBrief } from "./pipeline/brief.ts";
import type { Bib } from "./pipeline/cite.ts";
import type { AnyFigure } from "./figures/types.ts";
import type { Series } from "./pipeline/layout.ts";

// The engine's own directory: its client script, base stylesheet, and
// node_modules (KaTeX's fonts) are read from here, never from the book.
export const KIT = dirname(fileURLToPath(import.meta.url));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export type DeepPartial<T> = T extends (...a: Any[]) => Any ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

// A callout kind a book adds to the built-in ones (definition, theorem, ...).
export interface CalloutDef {
  label: string; // the English word; other languages come from i18n.<lang>.callout.<kind>
  collapsed?: boolean; // renders as <details>, closed, like a solution
  prefix?: string; // cross-reference prefix ("def"), with numbered
  numbered?: boolean;
}

export interface BookConfig {
  // The bookkit version this book was built against: a tag or a commit of the
  // checkout beside the book. The build refuses any other state of that
  // checkout unless --any-bookkit (or BOOKKIT_ANY=1) is given.
  bookkit?: string;

  // ---- where things live ----------------------------------------------------
  editions?: Lang[]; // default: en and zh, each if <lang>/book.yml exists
  original?: Lang; // the edition a translated page falls back to; default "en"
  refs?: string | false; // directory of .bib files (and rekey.json); default "refs" when it exists
  figures?: string | false; // directory of figure modules; default "src/figures" when it exists
  stylesheet?: string; // the book's own stylesheet, copied as is; default: the engine's styles/book.css
  theme?: Theme; // with the engine's stylesheet: token values that replace its defaults
  css?: string[]; // with the engine's stylesheet: files appended to it (the styles of the book's own features)
  assets?: string; // directory holding favicon.svg and og-<lang>.png; default "src/styles"
  cover?: string; // module exporting coverArt(): string, written to assets/cover-art.svg
  // CSS added to the link-preview image of an edition (bookkit og-image), for a title
  // or subtitle that does not fit above the cover art at the default sizes. The cover's
  // text is .bc-author, .bc-title, and .bc-sub, as on the landing page, and the cover
  // is a size container, so a size in cqw is the one the book's stylesheet gives.
  ogCss?: Partial<Record<Lang, string>>;
  client?: string; // module exporting mount(): void, bundled into the page script and called after the figures mount
  // Name the engine's modules in the page script as files of the book under this directory
  // ("src", where a book's own copy of the engine was). A book that moved onto bookkit keeps
  // the chunk file names it had; without it they follow the engine's own layout.
  engineAt?: string;

  // ---- a book of plain notes (no book.yml, no front matter) ------------------
  // When `content` is set there is one edition (and one per translation), built
  // from this list instead of <lang>/book.yml; the notes' pages are written at
  // the site's root.
  content?: string; // directory of the Markdown pages ("docs")
  pages?: string[]; // the pages in reading order, relative to `content`
  // A Markdown file, anywhere in the repository, rendered as the site's index.html:
  // the landing page, first in the sidebar. Without it the root forwards to the first page.
  home?: string;
  lang?: Lang; // default "en"
  title?: string;
  subtitle?: string;
  author?: string;
  repo?: string; // https://github.com/<owner>/<name>
  url?: string; // the published site's root, ending in /
  // Editions of the notes in other languages, by language. The notes above stay at the
  // site's root; a translation is written under <lang>/, from the same page list read
  // from its own directory. A page it does not have yet is built from the original's
  // file and marked, as in a book with editions.
  translations?: Partial<Record<Lang, Translation>>;

  // ---- links to source files -------------------------------------------------
  // With `sources` set, a relative link from a page to a file outside the
  // content directory becomes a page of the site showing that file; links
  // between pages (other.md) and to files beside them are resolved too, and a
  // link to a directory or a missing file is an error.
  // `branch` is the branch the GitHub links name ("main"); `path` is the book's own
  // directory inside its repository, for a book that is not at the repository's root.
  // `directories`: a link to a directory leads to it on GitHub (<repo>/tree/<branch>/<path>)
  // instead of being an error.
  sources?: boolean | { branch?: string; path?: string; directories?: boolean };

  // ---- the figures of plain notes (needs `sources`) -----------------------------
  // A paragraph that holds one image becomes a <figure>. `inline`: an SVG file is placed
  // into the page as markup, so the page's theme switch reaches the dark rules it carries.
  // `captions`: the alt text shows under the figure. `zoom`: the figure opens large, with
  // pan and zoom, on click or Enter.
  images?: { inline?: boolean; captions?: boolean; zoom?: boolean };

  // ---- tables on a Chinese page ---------------------------------------------------
  // `keep`: a table cell that holds Chinese and is at most this many characters wide
  // stays on one line (a Chinese character counts 1, a Latin letter, digit or space a
  // half). Chinese may break between any two characters, so without it a narrow column
  // shows one character per line. Off without the key: a book has the tables it had.
  tables?: { keep?: number };

  // ---- formulas in a line of text -------------------------------------------------
  // `mark`: a mark that touches an inline formula, closing (，。、） or , . ) and so on) or
  // opening (（ “ or ( and so on), stays on the formula's line when the formula is one
  // piece or shows at most this many characters (24 suits a phone). Without it a comma can start
  // a line and a parenthesis can end one, because a browser may break between a formula
  // and the mark beside it. Off without the key.
  math?: { mark?: number };

  // ---- the site around the pages --------------------------------------------------
  // The site header: an optional logo (an SVG file, drawn in the ink color) beside the
  // name, a link to the repository (when `repo` is set; false to leave it out), the
  // search, and one button that changes between the light theme (the default) and the
  // dark one. Without the key a book has the header it always had.
  header?: { logo?: string; repo?: boolean };
  // The series the book belongs to: a strip under every page's footer, and a block at
  // the end of the landing page. The current item is marked and is not a link.
  series?: Series;

  // ---- checks ------------------------------------------------------------------
  checks?: {
    brief?: boolean; // every chapter, part page, and landing page has a brief; default true
    status?: boolean; // every chapter's front matter declares a known status; default false
    translated?: boolean; // a page missing from a translated edition is an error; default true
  };

  // ---- what the pipeline writes ---------------------------------------------
  brief?: { rows?: string[]; unpointed?: string[] }; // the brief's rows, and those whose bullets need no section pointer
  callouts?: Record<string, CalloutDef>;
  macros?: Record<string, string>; // KaTeX macros added to (or replacing) the engine's
  i18n?: Partial<Record<Lang, DeepPartial<UI>>>; // words that replace the engine's
  titleNumber?: boolean; // "Chapter 3" on its own line above the title; default false
  canonical?: boolean; // <link rel="canonical"> on every page when the book has a url; default true
  fonts?: string | false; // stylesheet URL of the web font; default: Inter from Google Fonts
  footer?: {
    year?: string; // default "2026"
    license?: { name: string; url: string } | false; // default CC BY-NC-SA 4.0; false: no copyright line
    stats?: boolean; // the page-view counter filled by changkun.de/urlstat; default true
    // With an author or an organization the footer opens with a line naming them, and
    // links to the page's own source on GitHub (when `repo` is set; source: false leaves it out).
    author?: { name: string; url?: string };
    org?: { name: string; url?: string; mark?: string }; // mark: an SVG file, drawn in the ink color
    source?: boolean;
  };

  // ---- what only this book does -------------------------------------------------
  flags?: string[]; // extra command-line flags the hooks read, so the command line accepts them
  watch?: string[]; // more directories whose changes rebuild the site under `bookkit dev`
  // The two figures `bookkit large` tries: "page.html#fig-id" of one that takes pointer input
  // (and the parameter a tap on its plot sets, "d" by default) and of one that does not.
  large?: { pointer: string; plain: string; param?: string };
  hooks?: Hooks | Hooks[];
}

// One translation of a book of plain notes (key `translations`).
export interface Translation {
  content: string; // directory of the translated pages ("docs/zh"), named as in `pages`
  home?: string; // the translated landing page ("README.zh.md"); needs the book's own `home`
  title?: string; // the edition's own title, subtitle, and author; default: the book's
  subtitle?: string;
  author?: string;
  series?: Series; // the series as this edition names it; default: the book's
}

// Token values for the engine's stylesheet: CSS custom properties without the
// leading "--" ({ accent: "#38538f", "font-ui": "Georgia, serif" }). `dark`
// replaces values in the dark theme only.
export interface Theme { [token: string]: string | Record<string, string> | undefined; dark?: Record<string, string> }

// One rendered page while an edition is being built. Hooks change `body`.
export interface PageRender {
  page: Page;
  env: ChapterEnv;
  brief?: ParsedBrief;
  body: string;
}

// One edition while it is being built, as hooks see it.
export interface EditionRender {
  lang: Lang;
  book: Book;
  md: Any; // the markdown-it instance of this edition
  ui: UI;
  bib: Bib;
  titles: Map<string, string>; // href -> title HTML
  labels: Map<string, Label>;
  labelsByKey: Map<string, { authors: string; year: string }>;
  rendered: Map<string, { body: string; env: ChapterEnv }>; // filled page by page
  parsed: Array<{ p: Page; env: ChapterEnv; brief?: ParsedBrief }>;
  errors: string[];
}

export interface BuildCtx {
  config: ResolvedConfig;
  argv: string[]; // the command line after "build"
  out: string; // the output directory
  errors: string[]; // reported before any page is written; a strict build fails on them
  figures: Map<string, AnyFigure>;
  has(flag: string): boolean;
}

// The places where a book's own code joins the build. Each hook runs at one
// fixed point, in the order the hooks are listed; none is required.
export interface Hooks {
  // Once, before any edition is read: load what the other hooks need.
  setup?(ctx: BuildCtx): void | Promise<void>;
  // A page's Markdown before it is parsed.
  source?(src: string, page: Page, lang: Lang): string;
  // The brief box of a page, before it is placed.
  briefBox?(html: string, page: Page, ed: EditionRender): string;
  // A page, rendered and with its brief placed, before its reference lists.
  page?(r: PageRender, ed: EditionRender): void;
  // An edition, with every page rendered, before the part pages, the landing
  // page, and the bibliography get their lists.
  edition?(ed: EditionRender): void;
  // After a chapter's title in the landing page's table of contents.
  tocEntry?(page: Page, ed: EditionRender): string;
  // A whole page, before @@ROOT@@ and @@VERSION@@ are filled in.
  html?(html: string, page: Page, ed: EditionRender): string;
  // After every page is written: files the book adds to the site.
  write?(ctx: BuildCtx, editions: EditionRender[]): void | Promise<void>;
  // Modules the page script may import as "virtual:<name>".
  virtual?: Record<string, () => { contents: string; resolveDir: string }>;
  // The esbuild options of the page script, to change in place (a plugin, a loader, a define).
  bundle?(options: BuildOptions, ctx: BuildCtx): void;
}

export function defineBook(c: BookConfig): BookConfig { return c; }

export interface ResolvedConfig extends BookConfig {
  editions: Lang[];
  original: Lang;
  refs: string | false;
  figures: string | false;
  assets: string;
  hookList: Hooks[];
  checks: { brief: boolean; status: boolean; translated: boolean };
}

export const CONFIG_FILE = "book.config.ts";

// Read book.config.ts from the book's root (the working directory) and fill
// in the defaults. A book without the file is one that follows every default.
export async function loadConfig(root = "."): Promise<ResolvedConfig> {
  const file = resolve(root, CONFIG_FILE);
  let c: BookConfig = {};
  if (existsSync(file)) {
    const mod = await import(pathToFileURL(file).href);
    if (!mod.default || typeof mod.default !== "object") throw new Error(`${CONFIG_FILE} must export the book's config as its default export`);
    c = mod.default as BookConfig;
  }
  return resolveConfig(c, root);
}

export function resolveConfig(c: BookConfig, root = "."): ResolvedConfig {
  const at = (p: string) => join(root, p);
  const plain = c.content !== undefined;
  if (plain && !c.pages?.length) throw new Error(`${CONFIG_FILE}: content is set, so pages must list the Markdown files in reading order`);
  if (!plain && c.pages) throw new Error(`${CONFIG_FILE}: pages needs content, the directory the pages are in`);
  if (!plain && c.home !== undefined) throw new Error(`${CONFIG_FILE}: home is the landing page of a book of plain notes; it needs content and pages`);
  if (c.images && !c.sources) throw new Error(`${CONFIG_FILE}: images needs sources, which resolves the images a page embeds`);
  const translated = translationLangs(c);
  const editions = plain ? [c.lang ?? "en", ...translated] : c.editions ?? (["en", "zh"] as Lang[]).filter((l) => existsSync(at(`${l}/book.yml`)));
  return {
    ...c,
    editions,
    // The notes themselves are what a translation falls back to.
    original: c.original ?? (translated.length ? c.lang ?? "en" : "en"),
    refs: c.refs ?? (existsSync(at("refs")) ? "refs" : false),
    figures: c.figures ?? (existsSync(at("src/figures")) ? "src/figures" : false),
    assets: c.assets ?? "src/styles",
    hookList: c.hooks ? (Array.isArray(c.hooks) ? c.hooks : [c.hooks]) : [],
    // A book of plain notes has no front matter, so nothing to check a brief in.
    checks: { brief: c.checks?.brief ?? !plain, status: c.checks?.status ?? false, translated: c.checks?.translated ?? true },
  };
}

// The languages of a book's translations, after checking what each says. A
// translation belongs to a book of plain notes; a book with <lang>/book.yml
// has an edition per language instead.
function translationLangs(c: BookConfig): Lang[] {
  if (c.translations === undefined) return [];
  if (c.content === undefined) throw new Error(`${CONFIG_FILE}: translations needs content; a book with <lang>/book.yml has an edition per language instead`);
  const lang = c.lang ?? "en";
  const dir = (p: string) => normalize(p).replace(/\/+$/, "");
  const langs = Object.keys(c.translations) as Lang[];
  for (const l of langs) {
    const t = c.translations[l];
    if (!(["en", "zh"] as string[]).includes(l)) throw new Error(`${CONFIG_FILE}: translations.${l}: the engine has words for en and zh only`);
    if (l === lang) throw new Error(`${CONFIG_FILE}: translations.${l}: the notes are in ${lang} already (lang)`);
    if (!t || typeof t.content !== "string" || !t.content) throw new Error(`${CONFIG_FILE}: translations.${l}.content must name the directory of the translated pages`);
    if (dir(t.content) === dir(c.content)) throw new Error(`${CONFIG_FILE}: translations.${l}.content is the notes' own directory; a translation needs one of its own`);
    if (t.home !== undefined && c.home === undefined) throw new Error(`${CONFIG_FILE}: translations.${l}.home translates the landing page, and the book has none (home)`);
  }
  if (c.original !== undefined && c.original !== lang) throw new Error(`${CONFIG_FILE}: original is ${c.original}, and the notes are in ${lang}; the notes are what a translation falls back to`);
  return langs;
}

// ---- the version pin ----------------------------------------------------------

export interface KitState { commit?: string; dirty: boolean; version: string; git: boolean }

const git = (dir: string, ...args: string[]) => {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : undefined;
};

// The state of the bookkit checkout: its commit, whether files differ from
// that commit, and the version in its package.json.
export function kitState(dir = KIT): KitState {
  const version = (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { version: string }).version;
  // Only a checkout whose top level is this directory counts: a copy inside
  // another repository has no history of its own.
  const top = git(dir, "rev-parse", "--show-toplevel");
  if (!top || realpathSync(top) !== realpathSync(dir)) return { dirty: false, version, git: false };
  const commit = git(dir, "rev-parse", "--verify", "--quiet", "HEAD^{commit}");
  const dirty = (git(dir, "status", "--porcelain") ?? "") !== "";
  return { commit, dirty, version, git: true };
}

// Why the checkout is not what the book is pinned to, or undefined when it is.
// The pin is a tag or a commit; it matches when it names the checkout's HEAD
// and no file differs from it. Without git (a copied directory), the pin must
// be "v" + the package version.
export function pinProblem(pin: string | undefined, dir = KIT): string | undefined {
  const override = "pass --any-bookkit (or set BOOKKIT_ANY=1) to build with the checkout as it is";
  if (!pin) return `${CONFIG_FILE} names no bookkit version; add bookkit: "<tag or commit>", or ${override}`;
  const s = kitState(dir);
  if (!s.git) {
    if (pin === `v${s.version}` || pin === s.version) return undefined;
    return `this book is pinned to bookkit ${pin}, and ${dir} is version ${s.version} with no git history to check a commit against; ${override}`;
  }
  if (!s.commit) return `this book is pinned to bookkit ${pin}, and the checkout at ${dir} has no commit yet; ${override}`;
  // A tag, or a commit by its hash. A branch name moves, so it is not a version.
  const want = git(dir, "rev-parse", "--verify", "--quiet", `refs/tags/${pin}^{commit}`)
    ?? (/^[0-9a-f]{7,40}$/.test(pin) ? git(dir, "rev-parse", "--verify", "--quiet", `${pin}^{commit}`) : undefined);
  if (!want) return `this book is pinned to bookkit ${pin}, which is not a tag or commit of the checkout at ${dir} (at ${s.commit.slice(0, 12)}); fetch it there, or ${override}`;
  if (want !== s.commit) return `this book is pinned to bookkit ${pin} (${want.slice(0, 12)}), and the checkout at ${dir} is at ${s.commit.slice(0, 12)}; check out ${pin} there, change the pin in ${CONFIG_FILE}, or ${override}`;
  if (s.dirty) return `this book is pinned to bookkit ${pin}, and the checkout at ${dir} is at that commit with uncommitted changes; commit or stash them, or ${override}`;
  return undefined;
}
