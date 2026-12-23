# bookkit

The static-site engine behind the books on changkun.de. It turns Markdown
chapters into a site: numbered headings, equations (KaTeX), citations from
BibTeX, cross-references across chapters, callouts, interactive figures
written as TypeScript modules and rendered to SVG at build time, a search
index, a light and a dark theme.

The engine was first copied from book to book. bookkit holds it once. A book
keeps what is its own: its text, its structure, its figures, its cover, its
stylesheet, and the few steps of the build only it needs.

Node 24.2 or newer runs it. There is no compile step: Node runs the
TypeScript sources directly, and esbuild bundles the page script.

Books built with it:

- [Bayesian Optimization](https://changkun.de/bobook/) ([source](https://github.com/changkun/bobook))
- [Consensus](https://changkun.de/consensus-theories/) ([source](https://github.com/changkun/consensus-theories))
- [Interpretability by Hand](https://changkun.de/minterp/), a book of plain notes ([source](https://github.com/changkun/minterp))
- [AI Alignment](https://changkun.de/alignbook/)
- [Scalable Oversight](https://changkun.de/scalable-oversight/)

## Contents

- [How a book uses it](#how-a-book-uses-it)
- [Command line](#command-line)
- [Config](#config)
- [Hooks](#hooks)
- [The stylesheet and its theme](#the-stylesheet-and-its-theme)
- [The version pin](#the-version-pin)
- [A book of plain notes](#a-book-of-plain-notes)
- [Translating a book of plain notes](#translating-a-book-of-plain-notes)
- [The site around plain notes](#the-site-around-plain-notes)
- [Starting a new book](#starting-a-new-book)
- [Migrating a book that carries its own engine](#migrating-a-book-that-carries-its-own-engine)
- [What is in here](#what-is-in-here)
- [Working on the engine](#working-on-the-engine)

## How a book uses it

bookkit is a checkout beside the book:

```
dev/
  bookkit/        this repository, with its own node_modules
  alignbook/      a book
```

The book depends on it by path:

```json
{ "dependencies": { "bookkit": "file:../bookkit" } }
```

`npm install` in the book makes `node_modules/bookkit` a link to the
checkout. The book's own code imports engine modules by that name:

```ts
import { defineFigure } from "bookkit/figures/types.ts";
import { el, svg } from "bookkit/figures/lib/svg.ts";
```

Two things make this work, and both are worth knowing when something breaks:

- Node refuses to run TypeScript from inside `node_modules`, and decides by
  the file's real path. A link's real path is the checkout, so the engine's
  `.ts` files run. A copy of bookkit inside `node_modules` (a registry
  install, `npm pack`) would not.
- The engine's dependencies (markdown-it, KaTeX, highlight.js, esbuild, yaml)
  are resolved from the engine's real path, so they are installed in bookkit
  (`npm ci` there), not in the book. A book needs only what its own code
  imports.

A build from a snapshot works the same way. The books publish from
`git archive HEAD` unpacked into `.cache/snapshot` with `node_modules` linked
in; the link leads to the book's `node_modules`, which leads to the checkout.

## Command line

Run from the book's root. In an npm script the command is `bookkit`; in a
Makefile or a snapshot directory, `node node_modules/bookkit/bin/bookkit.ts`.

```
bookkit build [options]     build the site into _site/
  --out <dir>               write somewhere else, so several builds can run at once
  --lenient                 report errors but still write the site
  --only <lang>             build one edition
  --gallery                 add a page that embeds every figure module
  --dev                     unminified script with source maps
  --any-bookkit             do not hold the bookkit checkout to the book's pin
  (and the flags the book's config names under `flags`)

bookkit dev                 build, serve http://localhost:4400 (PORT=...), rebuild on change

bookkit shots <page.html ...> | --all [--fig <name>] [--open] [--site <dir>] [--shots <dir>]
                            load pages in headless Chromium at 1280 and 390 px and report
                            figure errors, console errors, overflow, KaTeX errors; --open
                            opens every folded box first, so the pictures show solutions;
                            --fig captures one figure alone, without the page's header
bookkit large [<pointer-page.html#fig-id> <plain-page.html#fig-id>] [--site <dir>]
                            check the large view of figures on a phone with touch input
bookkit sweep [page.html ...] [--site <dir>] [--base /sub/] [--from 320] [--to 2560] [--step 20]
                            set the window to every width and report overlaps, a page that
                            scrolls sideways, buttons without a gap
bookkit bounce [page.html] [--site <dir>] [--base /sub/] [--shots <dir>]
                            pull past the top with a synthetic gesture and check that the
                            header stays, the window scrolls, and the page keeps its bounce
bookkit og-image [lang]     render the link-preview image into the assets directory
bookkit contrast [file.css] check the contrast of the stylesheet's color tokens
bookkit refs-enrich | refs-resolve | refs-lookup
                            bibliography tools (tools/refs/)
bookkit migrate             see "Migrating a book"
```

A strict build (no `--lenient`) writes nothing when a page has an error: an
unknown citation key, an unresolved cross-reference, a KaTeX error, a figure
parameter out of range, a missing brief, a link to a file that is not there.

Environment: `BOOKKIT_ANY=1` is `--any-bookkit`; `BOOK_URL` replaces the
book's `url`; `PORT` sets the dev server's port; `CHROME` names the Chromium
the browser tools drive; `BOOKKIT_TRACE=1` prints a stack trace with an error.

## Config

The structure of an edition stays in `<lang>/book.yml` (title, subtitle,
author, repo, url, `first_part`, front, parts with chapters, appendices,
back), and each chapter may open with YAML front matter (status, synopsis,
brief). `pipeline/book.ts` documents both.

Everything else is `book.config.ts` at the book's root. It exports one
object; `defineBook` only gives it its type. Every key is optional except
`bookkit`. Paths are relative to the book's root.

```ts
import { defineBook } from "bookkit/config.ts";

export default defineBook({
  bookkit: "v0.1.0",
  stylesheet: "src/styles/book.css",
  cover: "src/cover.ts",
});
```

### The pin

| Key | Meaning |
|---|---|
| `bookkit` | The bookkit version the book is built against: a tag or a commit. See [The version pin](#the-version-pin). |

### Where things are

| Key | Default | Meaning |
|---|---|---|
| `editions` | `en` and `zh`, each if `<lang>/book.yml` exists | The editions to build, in order. With both, the site's root opens the one in the reader's language: the choice kept in `localStorage` under `lang`, then the first of the browser's languages that is English or Chinese, then English; WeChat's browser gets Chinese, and a browser without scripts the first edition. With one, the root forwards to it. |
| `original` | `"en"`; with `translations`, `lang` | The edition a translated page falls back to while it is not translated. |
| `refs` | `"refs"` if it exists | Directory of `.bib` files and `rekey.json`. `false`: no bibliography. |
| `figures` | `"src/figures"` if it exists | Directory of figure modules; each `*.ts` in it is a figure named after its file. `false`: no figures. |
| `stylesheet` | the engine's `styles/book.css` | The book's own stylesheet, copied byte for byte to `assets/book.css`. |
| `theme` | none | With the engine's stylesheet: token values. See [The stylesheet and its theme](#the-stylesheet-and-its-theme). |
| `css` | none | With the engine's stylesheet: files appended to it (the styles of the book's own features). |
| `assets` | `"src/styles"` | Directory holding `favicon.svg` and `og-<lang>.png`. Without a favicon the engine's is used. |
| `cover` | none | Module exporting `coverArt(): string` (SVG), written to `assets/cover-art.svg`. |
| `ogCss` | none | Per edition, CSS added to the link-preview image (`og-image`): `{ en: ".bc-title { font-size: 8.6cqw }" }` for a title too long for the cover at the default size. The cover's text is `.bc-author`, `.bc-title`, `.bc-sub`. |
| `client` | none | Module exporting `mount(): void`. It is bundled into the page script and called once, after the figures mount. A book's film player or live cover starts here. |
| `engineAt` | none | Name the engine's modules in the page script as files of the book under this directory (`"src"`). A book that moved onto bookkit then keeps the chunk file names it had. Without it they are named by the engine's layout. Either way the names do not depend on where the checkout is. |

### A book of plain notes

| Key | Default | Meaning |
|---|---|---|
| `content` | none | Directory of the Markdown pages. Setting it means: one edition (and a second with `translations`), no `book.yml`, pages written at the site's root. |
| `pages` | required with `content` | The pages in reading order, relative to `content`. A page named `index.md` is the landing page. |
| `home` | none | A Markdown file anywhere in the repository (`"site/index.md"`), rendered as the site's `index.html`: the landing page. Without it the root forwards to the first page. |
| `lang` | `"en"` | The language of the notes. |
| `title`, `subtitle`, `author`, `repo`, `url` | empty | What `book.yml` would hold. `repo` is `https://github.com/<owner>/<name>`; `url` is the published site's root, ending in `/`. |
| `translations` | none | `{ zh: { content, home, title, subtitle, author, series } }`: the notes in another language, written under `zh/` from the same `pages`. Only `content` is required. See [Translating a book of plain notes](#translating-a-book-of-plain-notes). |

### Links to source files

| Key | Default | Meaning |
|---|---|---|
| `sources` | off | `true` or `{ branch, path, directories }`. Resolve every relative link and image of a page. See [A book of plain notes](#a-book-of-plain-notes). `branch` (default `"main"`) is the branch the GitHub links name; `path` is the book's directory inside its repository when it is not the root; `directories: true` sends a link to a directory to GitHub instead of failing. |

### The site around plain notes

Each is off until the config names it. See [The site around plain notes](#the-site-around-plain-notes).

| Key | Meaning |
|---|---|
| `images.inline` | An SVG a page embeds on a line of its own is placed into the page as markup, so the page's theme reaches it. Needs `sources`. |
| `images.captions` | The alt text shows as a caption under the figure. |
| `images.zoom` | A figure opens large, with pan and zoom, on click or Enter. |
| `header` | `{ logo, repo }`. The site header: a logo (an SVG file, drawn in the ink color), a link to the repository (`repo: false` leaves it out), the search, one button that changes the theme. |
| `footer.author`, `footer.org` | `{ name, url }` and `{ name, url, mark }`. The footer opens with a line naming them; `mark` is an SVG file drawn in the ink color. |
| `footer.source` | With an author line and a `repo`: a link to the page's own source on GitHub. Default `true`. |
| `series` | `{ name, note, items: [{ title, url, label, note, current }] }`. A strip under every page, a block on the landing page. |

### Checks

| Key | Default | Meaning |
|---|---|---|
| `checks.brief` | `true`; `false` with `content` | Every chapter, part page, and landing page has a `brief` in its front matter, unless its status is `outline`. |
| `checks.status` | `false` | Every chapter's front matter gives a status: `outline`, `draft`, `review`, or `done`. |
| `checks.translated` | `true` | A page missing from a translated edition or a translation of plain notes (built from the original instead) is an error. |

### What the pipeline writes

| Key | Default | Meaning |
|---|---|---|
| `brief.rows` | `["ideas", "evidence", "open"]` | The rows a brief may have, in the order shown. A row not listed is an error. |
| `brief.unpointed` | `[]` | Rows whose bullets need no pointer at a section (`@sec-...`). |
| `callouts` | none | Callout kinds the book adds: `{ hint: { label: "Hint", collapsed: true } }`. `collapsed` renders a closed `<details>`; `numbered` with `prefix` numbers it and makes it a cross-reference target. A kind the engine does not know renders as `<div class="block block-<kind>">`. |
| `macros` | none | KaTeX macros added to the engine's (`pipeline/macros.ts`): `{ "\\EI": "\\operatorname{EI}" }`. |
| `i18n` | none | Words that replace the engine's, by language, in the shape of `UI` in `pipeline/i18n.ts`: `{ zh: { brief: { head: "本章导读" } } }`. Nested records merge; other values replace. |
| `tables.keep` | off | On a Chinese page, a table cell that holds Chinese and is at most this many characters wide stays on one line (a Chinese character counts 1, a Latin letter, digit or space a half): `{ keep: 8 }`. Chinese may break between any two characters, so a column of short cells is otherwise squeezed to one character per line. |
| `math.mark` | off | A mark that touches an inline formula, closing (`，。）`, `,.)`) or opening (`（“`, `(`), stays on the formula's line when the formula is one piece or shows at most this many characters: `{ mark: 24 }`. A browser may break between a formula and the mark beside it, so a comma can otherwise start a line; a longer formula of several pieces keeps its own places to break. A sign between two pieces counts as one more, for the space around it. |
| `titleNumber` | `false` | A chapter, appendix, or part title carries its number ("Chapter 3") on a line above it. |
| `canonical` | `true` | `<link rel="canonical">` on every page, when the book has a `url`. |
| `fonts` | Inter from Google Fonts | The web font's stylesheet URL, written into the page as given. `false`: none. |
| `footer.year` | `"2026"` | The copyright year. |
| `footer.license` | CC BY-NC-SA 4.0 | `{ name, url }`, or `false`: no license and no copyright line. |
| `footer.stats` | `true` | The page-view counter filled by changkun.de/urlstat. |

### What only this book does

| Key | Meaning |
|---|---|
| `hooks` | One object or a list. See [Hooks](#hooks). |
| `flags` | Command-line flags the hooks read (`["--films-draft"]`). A flag neither the engine nor the book names is refused. |
| `watch` | More directories whose changes rebuild the site under `bookkit dev`. |
| `large` | The two figures `bookkit large` tries: `{ pointer: "page.html#fig-id", plain: "page.html#fig-id", param: "d" }`. `pointer` takes pointer input, and a tap on its plot sets `param`; `plain` does not. |

## Hooks

A hook is where a book's own code joins the build. Each runs at one fixed
point; with several hook objects, each point runs them in the order listed.

| Hook | Runs | Use |
|---|---|---|
| `setup(ctx)` | Once, after the figures are loaded, before any edition is read. May be async. | Load what the other hooks need. Push problems to `ctx.errors`. |
| `source(src, page, lang)` | For each page, before its Markdown is parsed. Returns the text to parse. | Remove drafting markers. |
| `briefBox(html, page, ed)` | When a page's brief box is rendered, before it is placed. Returns the box. | Change its labels on some pages. |
| `page(r, ed)` | For each page, after the Markdown is rendered and the brief is placed, before the reference lists are added. Changes `r.body`. | Insert a block below the brief or the title. |
| `edition(ed)` | Once per edition, when every page is rendered, before the part pages, the landing page, and the bibliography get their lists. Changes `ed.rendered`. | What needs every page's text. |
| `tocEntry(page, ed)` | For each chapter in the landing page's table of contents. Returns HTML placed after the title. | A mark on some chapters. |
| `html(html, page, ed)` | For each page, on the whole document, before `@@ROOT@@` and `@@VERSION@@` are filled in. Returns the document. | Link every mention of a file. |
| `write(ctx, editions)` | Once, after every page is written. May be async. | Add files to `ctx.out`. |
| `virtual` | A record of modules the page script may import as `virtual:<name>`; each value returns `{ contents, resolveDir }`. | A generated map of lazy imports. |
| `bundle(options, ctx)` | Once, on the esbuild options of the page script, to change in place. | A plugin, a loader, a define. |

`ctx` is `{ config, argv, out, errors, figures, has(flag) }`. `ed` is one
edition while it is built: `{ lang, book, md, ui, bib, titles, labels,
labelsByKey, rendered, parsed, errors }`. `r` is `{ page, env, brief, body }`.
The types are in `config.ts`. An error a hook finds on a page goes to that
page's `env.errors`.

In a page's HTML, `@@ROOT@@` stands for the path back to the site's root, so
`href="@@ROOT@@en/index.html"` works from any page.

## The stylesheet and its theme

A book chooses one of two ways.

Its own stylesheet: `stylesheet: "src/styles/book.css"`. The file is copied
as it is. The book owns every rule, including those for what the engine
writes (the shell, callouts, figures, the brief, source pages). The books
that existed before the engine (bobook, alignbook, scalable-oversight) do
this.

The engine's stylesheet (`styles/book.css`), with a theme. Colors, fonts, and
measures are CSS custom properties on `:root`. `theme` gives some of them
other values; the build appends them after the engine's own:

```ts
theme: {
  accent: "#0f6b5c", "accent-ink": "#0b5347", "accent-soft": "#e7f2ef",
  "font-ui": "'IBM Plex Sans', sans-serif",
  dark: { accent: "#7fd1c1", "accent-ink": "#a5e0d4", "accent-soft": "#1d2f2b" },
}
```

Names are written without the leading `--`. The plain keys apply to the
light theme; `dark` applies to the dark one. A token left out keeps the
engine's value in that theme.

| Tokens | Role |
|---|---|
| `accent`, `accent-ink`, `accent-soft` | Links and the few colored controls |
| `bg`, `bg-2`, `bg-3` | The page and its two raised surfaces |
| `ink`, `prose`, `ink-2`, `ink-3` | Headings, body text, secondary, muted |
| `rule`, `rule-strong` | Hairlines |
| `font-ui`, `font-body`, `font-mono` | Type (set `fonts` to load a web font) |
| `col`, `side`, `toc` | Width of the column, the sidebar, the outline |
| `fig-c1` ... `fig-c8`, `fig-ink`, `fig-grid`, `fig-paper`, ... | Figure series and surfaces |
| `c-def`, `c-thm`, `c-ex`, `c-key`, ... | Callout labels |
| `hl-kw`, `hl-str`, `hl-num`, `hl-com`, `hl-fn`, `hl-built` | Code highlighting |

`bookkit contrast` checks that every text tone reaches 4.5:1 on the surfaces
it is set on. Run it on `_site/assets/book.css` to include the theme.

Sharing the pipeline does not make books look alike: the cover art, the
figures, the films, the words, and the whole stylesheet or its tokens are
each book's.

## The version pin

A book names the bookkit version it was built against:

```ts
bookkit: "v0.1.0",        // a tag, or a commit: "3f2a9c1e..."
```

Before it reads anything, a build compares the pin with the checkout beside
the book and stops when they differ:

| The checkout | Result |
|---|---|
| HEAD is the pinned tag or commit, and no file differs from it | builds |
| HEAD is another commit | "this book is pinned to bookkit v0.1.0 (3f2a9c1e), and the checkout at ... is at 8b1d07aa; check out v0.1.0 there, change the pin in book.config.ts, or pass --any-bookkit" |
| HEAD is the pinned commit, with uncommitted changes | stops, says so |
| the pin is not a tag or a commit hash of the checkout (a branch name moves, so it does not count) | stops, says to fetch it |
| no commit yet | stops |
| not a git repository (a copied directory) | the pin must be `v` plus the version in bookkit's `package.json` |
| the config names no version | stops |

`--any-bookkit`, or `BOOKKIT_ANY=1`, builds with the checkout as it is. That
is for working on the engine and a book together, not for publishing.

To move a book to a newer bookkit: check out the new tag in `../bookkit`,
run `npm ci` there if its lockfile changed, build the book, compare the site
with the last one, and change the pin.

## A book of plain notes

A repository whose notes are plain Markdown (no front matter, no parts) is a
book with a page list:

```ts
export default defineBook({
  bookkit: "v0.1.0",
  title: "Interpretability by Hand",
  repo: "https://github.com/changkun/minterp",
  content: "docs",
  pages: ["01-read.md", "02-probe.md", "03-patch.md"],
  sources: true,
});
```

- Pages are written at the site's root: `docs/01-read.md` is `01-read.html`.
  The root forwards to the first page, or is the page named `index.md`.
  A translation is written under its language (see the next section).
- Nothing is numbered. A note that wants a number writes it in its title.
- No brief is asked for. Front matter is read when a note has it.
- The sidebar lists the pages; each page has its outline.

With `sources`, every relative link and image of a page is resolved against
the repository:

| A page writes | The site gets |
|---|---|
| `[next](02-probe.md)` | a link to that page (`02-probe.html`); a `#fragment` is kept |
| `![plot](figures/read.svg)` | the image, copied to the same place relative to the pages (an image elsewhere in the repository goes under `files/<its path>`) |
| `[patch.py](../scripts/patch.py)` | a page showing the file, `src/scripts/patch.py.html`: highlighted, line numbers with ids (`#L12`), the pages that link to it, and a link to the file on GitHub (`<repo>/blob/<branch>/<path>`) |
| `[runs](../runs/read/)` (unless `sources.directories` sends it to GitHub), a missing file, a path that leaves the repository | an error of the page; a strict build fails |

Links with a scheme, to an anchor, or starting with `/` are left alone.
Without `sources`, every link is written as the author wrote it. `sources`
works in a book with editions too; a source page then belongs to the edition
that links to it (`en/src/...`).

`example/` is such a book: two notes, an SVG figure, a link to a script. The
tests build it.

## Translating a book of plain notes

The notes of a book of plain notes can have a translation. The notes keep
their addresses at the site's root; the translation is a second edition
under `<lang>/`:

```ts
export default defineBook({
  bookkit: "v0.1.0",
  title: "Interpretability by Hand",
  content: "docs",
  pages: ["01-read.md", "02-probe.md", "03-patch.md"],
  home: "README.md",
  sources: true,
  translations: {
    zh: { content: "docs/zh", home: "README.zh.md", title: "...", subtitle: "..." },
  },
});
```

- `lang` (default `en`) is the language of the notes, and the key under
  `translations` is the other one. The engine has words for `en` and `zh`,
  so a book has at most one translation. `translations` without `content` is
  an error.
- The translation has the same `pages`, read from its own `content`:
  `docs/zh/01-read.md` is `zh/01-read.html`. Its `home` is `zh/index.html`;
  it needs the book's own `home`. With no landing page at all,
  `zh/index.html` forwards to the translation's first page.
- A page the translation's directory does not have yet (or a landing page
  it does not name) is built from the notes' file and marked as not
  translated, as in a book with editions. `checks.translated` makes such a
  page an error; `--lenient` writes the site anyway.
- The translation's `title`, `subtitle`, and `author` replace the book's in
  its header, landing page, page titles, and link previews, and its
  `series` replaces the book's series. `i18n.zh` changes the engine's words
  as it does for an edition. `url` and `repo` stay the book's.
- Every page of either edition has the language button, which leads to the
  same page in the other edition, translated or not. Where both pages are
  translated and the book has a `url`, each also names the other in a
  `<link rel="alternate" hreflang>`. (A book with editions shows the button
  only where both pages are translated.)
- The sidebar, the landing page's list of pages, the previous and next
  links, and the search each hold the pages of their own edition.

With `sources`, a translated page's links resolve from its own file, so a
note in `docs/zh/` needs one more `../` to reach the repository's root:

| A page in `docs/zh/` writes | The site gets |
|---|---|
| `[next](02-probe.md)` | `zh/02-probe.html`, also while that page is not translated |
| `[the original](../01-read.md)` | `01-read.html`, the page of the notes |
| `![plot](../figures/read.svg)` | the image where the notes have it, `figures/read.svg`; an image inside `docs/zh/` goes under `zh/` |
| `[patch.py](../../scripts/patch.py)` | `zh/src/scripts/patch.py.html` |

A page that is still the notes' text links as the notes do, but to the
pages of the translation. A link from the notes to a file of the
translation (`README.zh.md`) leads to that page of the translation. An image
is copied once, for both editions. A source page belongs to the edition that
links to it, as in a book with editions: `zh/src/...` shows the file with the
translation's words and lists the translation's pages that link to it. A
source page has no language button.

The site header of such a book holds four buttons: the repository, the
search, the language, and the theme. With the engine's stylesheet, a build
of both editions appends `styles/translation.css` to it, which tightens the
header on a phone up to 380 px wide, so that the name keeps its longest word
whole and every button stays. A book with its own `stylesheet` carries such
rules itself.

The tools take the second edition into account. `shots --all` checks the
pages under `zh/` too, and skips a page that only forwards, wherever it is.
`sweep` without pages checks the translation's landing page as well as the
root. `og-image zh` uses the translation's title, subtitle, and author.
`dev` rebuilds when the translation's directory or landing page changes.

## The site around plain notes

A repository of notes that becomes a public site needs more than its pages.
Everything in this section is off until the config asks for it, so a book
that does not ask is built as before. The client code for it is a second
script (`assets/site.js`) that only such a book loads.

```ts
export default defineBook({
  bookkit: "v0.1.0",
  title: "Interpretability by Hand", repo: "https://github.com/changkun/minterp",
  content: "docs", pages: ["01-read.md", "02-probe.md"],
  home: "site/index.md",
  sources: { directories: true },
  images: { inline: true, zoom: true },
  header: { logo: "site/logo.svg" },
  footer: { license: false, author: { name: "A. Author", url: "https://example.org" },
            org: { name: "An Org", url: "https://example.org/org", mark: "site/mark.svg" } },
  series: { name: "A series", items: [{ label: "1", title: "First", url: "https://example.org/1/" },
                                      { label: "2", title: "Interpretability by Hand", current: true }] },
});
```

### The landing page

`home` names a Markdown file, anywhere in the repository. It is rendered as
`index.html` in the page shell and listed first in the sidebar under its own
`# title`. Its relative links and images resolve from where the file is, as
a note's do (`../docs/01-read.md` is a link to that page). Below its text the
build lists the pages (at `<!--CONTENTS-->` if the file has that marker) and,
with `series`, the series. Without `home` the root forwards to the first page.

### The changelog

A book that tells its readers what changed keeps a page `changelog.md` in each
edition, listed like any other page (under `back` in `book.yml`, or in
`pages`). Its entries are `## ` headings that open with a date, the latest
first: `## December 23, 2026`, `## 2026 年 12 月 23 日`. Where a landing page has
the marker `<!--UPDATED-->`, the build writes a link to that page with the date
of its first entry, so the line on the landing page never falls behind. The
marker without such a page, or a first entry without a date, is an error.

### Figures: SVG as markup, captions, the large view

With `images`, a paragraph that holds one image and nothing else becomes a
`<figure>`. An image inside a sentence stays where it is.

`images.inline`: an SVG file is placed into the page as markup. A figure
written by a plotting script often carries its own dark rules,

```css
@media (prefers-color-scheme: dark) { [style*="fill: #1f2328"] { fill: #e6edf3 !important } }
```

and as an `<img>` it follows the system's scheme, whatever the reader chose
on the page. Placed as markup, the same rules apply when the page is dark:
when the reader chose dark, or when the page follows a dark system. The
build also scopes every rule of the file to that one figure, gives its ids a
prefix of their own (with every `url(#...)` and `href="#..."` that names
one), removes the fixed size and keeps the `viewBox` (full width up to the
drawing's own width, its own aspect), and makes it `role="img"` with the alt
text as its name. An SVG without dark rules is placed unchanged; one with
neither a `viewBox` nor a size stays an `<img>`, as do PNG and JPEG files.

`images.captions`: the alt text is also shown under the figure.

`images.zoom`: the figure is a button. A click, Enter, or Space opens it
over the whole window:

| Input | Effect |
|---|---|
| wheel, or a pinch on a trackpad | zoom about the pointer |
| drag with the mouse, or with one finger | move |
| pinch with two fingers | zoom about the fingers |
| double click, double tap, `0` | back to the fitted size |
| `+` and `-`, or the buttons | zoom about the middle |
| Esc, or Close | close; focus returns to the figure |

The picture is sized, not scaled, so an SVG stays sharp. This is not the
large view of an interactive figure module (`figures/runtime/large.ts`),
which redraws the figure at another width.

### Links to directories

With `sources: { directories: true }` and a `repo`, a relative link to a
directory (`../runs/patch/`) leads to it on GitHub:
`<repo>/tree/<branch>/<path>`. Without the key such a link is an error.

### The header

`header: {}` replaces the top bar's content with the site header: the logo
(`header.logo`, an SVG file; its fills and strokes are drawn in the ink
color) beside the site's name, a link to the repository when `repo` is set
(`header.repo: false` leaves it out), the search, and one theme button. A
page opens light until the reader chooses; a click changes to the other
theme, and the button shows which one that is (the moon on a light page, the
sun on a dark one). The choice is kept in `localStorage` under `theme`, the
key the other pages of changkun.de share, so it holds across them. On a
phone every button of the header has the same height, and a name too long
for the room left beside them goes onto two lines of about equal length.

The header is `position: fixed`, as the top bar always was, and the window
itself scrolls: nothing sets `overscroll-behavior` on the page and the main
content has no scrolling box of its own, so the page keeps its elastic
scroll. `bookkit bounce` checks this in a browser.

Without `header` a book has the top bar and the two-state switch it had.

### The footer

With `footer.author` or `footer.org` the footer opens with a line naming
them, each with its link, the organization with its mark (`footer.org.mark`,
an SVG file drawn in the ink color). Under it: a link to the page's own
source on GitHub (`<repo>/blob/<branch>/<file>`, when `repo` is set) and the
link that opens an issue for the page. `footer.license: false` leaves out the
copyright line; with a license the line ends with "© year author · license".

### The series

`series` places the book among others. `items` are in order; `label` is what
stands before a title ("1", "2", "+" for a companion); the item marked
`current` is this book, shown marked and not as a link. It is written as a
compact strip under every page's footer and, with each item's `note`, as a
block at the end of the landing page.

### On a phone

A table wider than the column scrolls sideways inside its own box
(`.table-wrap`), a long code line inside its `<pre>`; the page itself never
scrolls sideways. A source page is a page like the others: the file's path
as its title, the link to the file on GitHub, the same header and footer.

### Checking it in a browser

Two commands check what only a browser can tell, on a built site:

```
bookkit sweep index.html 08-limits.html src/scripts/patch.py.html --base /minterp/
bookkit bounce 08-limits.html --base /minterp/
```

`sweep` loads each page once and sets the window to every width from 320 to
2560 px. At each width it reports a document that scrolls sideways, two
boxes of the header that overlap or leave the window, a site name that is
cut short or needs more than two lines, buttons in a row without a gap, overlapping items of the footer or the series strip, and a
table box or code block wider than the window. Where a figure opens large it
opens it at four widths, checks it the same way, and closes it with Escape.

`bounce` synthesizes a scroll gesture past the top of the page over the
DevTools protocol and captures the window while it runs: `scrollY` must stay
0 and the header's pixels must not change. It reports whether the content
moved (it does where the browser draws the elastic overscroll), then scrolls
the other way and checks that the window scrolls under an unmoved header.

`--base /minterp/` serves the site under that path, as a host that publishes
it in a sub-directory does (`shots` takes it too). Every address the build
writes is relative, so the site works from any directory.

`shots --all` loads every page from a server on this machine. A request that
the browser drops because the machine's own network changed during the load
(`net::ERR_NETWORK_CHANGED` and its relatives, common on Wi-Fi that renews
and on a phone's hotspot) says nothing about the page, so such a page is
loaded again, up to four times; an error still there on the last load is
reported like any other.

## Starting a new book

1. Check out bookkit beside the new repository and run `npm ci` in it.
2. In the book: `package.json` with `"type": "module"` and
   `"dependencies": { "bookkit": "file:../bookkit" }`, scripts
   `"build": "bookkit build"` and `"dev": "bookkit dev"`; then `npm install`.
3. For type checking, copy `tsconfig.json` from bookkit, set `include` to the
   book's directories, and add `typescript` and `@types/node` as dev
   dependencies.
4. Write `book.config.ts`. For plain notes, start from `example/`. For a book
   with parts, write `en/book.yml` and the chapters; `test/fixtures/classic`
   is the smallest such book.
5. Pin it: `bookkit: "<tag or commit of the checkout>"`.
6. Figures go in `src/figures/<name>.ts` (`figures/types.ts` is the
   contract; `test/fixtures/classic/src/figures/demo-wave.ts` is a small one).
   A chapter embeds one with a ` ```{figure} ` block.
7. `.gitignore`: `node_modules/`, `_site/`, `.cache/`.
8. In CI, check out bookkit at the pinned version beside the book, run
   `npm ci` in both, then `npm run build`.

## Migrating a book that carries its own engine

`tools/migrate.ts` moves a book that has its own copy of the engine
(`src/build.ts`, `src/pipeline/`, the figure runtime, the shared tools) onto
bookkit. From the book's root, on a clean working tree:

```
node ../bookkit/tools/migrate.ts --dry     # what would change
node ../bookkit/tools/migrate.ts           # do it
npm install
npx bookkit build --any-bookkit            # until the pin names a real version
npm test && npx tsc --noEmit
```

It finds the engine files by their place, rewrites every import that led to
one (`"./lib/svg.ts"` becomes `"bookkit/figures/lib/svg.ts"`), deletes them,
applies the book's recipe, edits `package.json`, and replaces the engine's
commands in the Makefile and the CI workflows. It works everything out first
and writes at the end. It never commits, installs, or builds. It lists what
is left for a person: imports that lead nowhere, and lines of documentation
that name a file that moved.

A recipe carries what a tool cannot derive: the book's `book.config.ts`, the
hooks that hold what its `build.ts` did for it alone, a few text edits, and
the engine files it keeps as its own for now. The header of
`tools/migrate.ts` gives the format. A recipe sits in
`migrations/<package name>/` (or where `--recipe` points) until its book has
moved; after that its files live in the book and the directory is deleted.
The three books that carried the engine (bobook, alignbook,
scalable-oversight) moved this way, and their recipes are in this
repository's history.

To check a migration, build the book before and after and compare:
`diff -r` of the two sites. The build stamps every page with a hash of the
time (`?v=` on the stylesheet and the script), so pin the clock for both
builds, or expect that one line to differ in every page.

`tools/accept.ts` does all of that without touching the book's repository:

```
node tools/accept.ts <book> --tests
node tools/accept.ts <book> --tests --env NAME=value    # a variable both builds need
```

It takes the book at its committed HEAD twice into `.cache/accept/`, builds
one copy with the engine the book carries and the other with bookkit after
`tools/migrate.ts`, both with the clock pinned, and counts the files that
differ. A migration is ready when it reports none.

## What is in here

```
bin/bookkit.ts         the command line
build.ts               the build: editions, pages, hooks, assets, the page script
dev.ts                 the development server
config.ts              the config's types, its defaults, the version pin
shims.d.ts             types of the generated modules
pipeline/
  book.ts              book.yml and the page list: structure, numbering, addresses
  markdown.ts          the Markdown dialect: math, citations, cross-references, callouts, figures
  bib.ts               the BibTeX reader and writer
  cite.ts              author-year labels and reference entries
  brief.ts             the brief at the top of a page
  i18n.ts              the words the build writes, in English and Chinese
  cjk.ts               spacing between Chinese and Latin text
  macros.ts            KaTeX macros
  layout.ts            the page shell
  sources.ts           link resolution, source pages, figures of plain notes
  svg.ts               SVG files placed into a page: themed, scoped, with ids of their own
  theme.ts             theme tokens as CSS
client/main.ts         the page script: theme, sidebar, citation cards, search, derivations
client/site.ts         a second script, only for books that ask: theme.ts (the site
                       header's theme button) and zoom.ts (a figure opened large)
figures/
  types.ts             the figure module contract
  registry.ts          finds a book's figure modules
  static.ts            the build-time render of a figure
  lib/                 what figures draw with: svg, scales, axes, plots, statistics, linear algebra
  runtime/             what makes a figure live in the browser: controls, timeline, large view
styles/book.css        the engine's stylesheet; translation.css, what a book of plain notes
                       with a translation adds to it; favicon.svg, the default icon
tools/
  shots.ts large.ts    browser checks
  sweep.ts bounce.ts   browser checks of the layout at every width and of the fixed header
  og-image.ts          the link-preview image
  site.ts              the static server and Chromium lookup the browser tools share
  contrast.py          contrast of the color tokens
  refs/                enrich.ts, resolve.ts, lookup.ts: bibliography tools
  migrate.ts accept.ts the migration tool, and the comparison that tests a migration
example/               a book of plain notes
test/                  the engine's tests, and the books they build (fixtures/)
```

Films are not here. Two books have chapter films, and their film code shares
a shape but not a line worth sharing: each keeps its own `src/films/` and
joins the build through hooks.

## Working on the engine

```
npm ci
npm test               # node --test: the dialect, whole builds, plain notes, the pin, migrate
npm run typecheck      # tsc --noEmit
npm run example        # build example/ into example/_site
```

Tests that run a build write under `.cache/test/`. A change to the engine is
checked against the books: build a book with the engine before and after
(`--any-bookkit`, `--out` to two directories) and compare the sites.

Code and tools are under the MIT License (`LICENSE`).
