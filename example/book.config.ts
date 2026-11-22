// A small book of plain notes, built by the engine it sits in. It shows the
// least a book needs (no book.yml, no front matter, no figures of its own),
// and the tests build it (test/example.test.ts).
//
//   cd example && node ../bin/bookkit.ts build --any-bookkit
//
// A book in its own repository names the bookkit version it is built against
// and is held to it; this one lives inside the engine, so it is built with
// --any-bookkit. (The import works here as it does in a book: inside the
// checkout, "bookkit" is the package's own name.)

import { defineBook } from "bookkit/config.ts";

export default defineBook({
  bookkit: "v0.1.0",
  title: "Example notes",
  subtitle: "Two plain notes, built with bookkit",
  author: "bookkit",
  repo: "https://github.com/changkun/bookkit",
  // The notes, in reading order. They have no front matter, so no briefs to check.
  content: "docs",
  pages: ["01-measure.md", "02-compare.md"],
  // A link from a note to a file outside docs/ becomes a page showing that file;
  // this book sits in example/ of its repository, so its GitHub links say so.
  sources: { branch: "main", path: "example" },
  // The engine's stylesheet with a color of its own.
  theme: { accent: "#0f6b5c", "accent-ink": "#0b5347", "accent-soft": "#e7f2ef", dark: { accent: "#7fd1c1", "accent-ink": "#a5e0d4", "accent-soft": "#1d2f2b" } },
  footer: { license: { name: "MIT", url: "https://opensource.org/license/mit" }, stats: false },
});
