// What this book tells bookkit (the engine in ../bookkit; its README documents every key).
// The structure of each edition is <lang>/book.yml; this file holds the rest.

import { defineBook } from "bookkit/config.ts";

export default defineBook({
  bookkit: "v0.1.0",
  stylesheet: "src/styles/book.css",
  cover: "src/cover.ts",
  client: "src/client/book.ts",
  // This book's chapters have no briefs.
  checks: { brief: false },
  // Pages carry no canonical link, as before the book moved onto bookkit.
  canonical: false,
  // Notation of this book, beside the engine's.
  macros: {
    "\\GP": "\\mathcal{GP}",
    "\\EI": "\\operatorname{EI}",
    "\\PI": "\\operatorname{PI}",
    "\\UCB": "\\operatorname{UCB}",
    "\\EUBO": "\\operatorname{EUBO}",
  },
});
