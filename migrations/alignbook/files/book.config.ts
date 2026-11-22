// What this book tells bookkit (the engine in ../bookkit; its README documents every key).
// The structure of the book is en/book.yml; this file holds the rest.

import { defineBook } from "bookkit/config.ts";
import { films, readerText } from "./src/hooks.ts";

export default defineBook({
  bookkit: "v0.1.0",
  stylesheet: "src/styles/book.css",
  cover: "src/cover.ts",
  client: "src/films/player.ts",
  // The page script names the engine's modules as this book's own copy of them was named
  // (src/figures/lib/svg.ts), so every chunk keeps the file name it had before the book moved
  // onto bookkit. Dropping the key renames the chunks once and changes nothing else.
  engineAt: "src",
  // A chapter film marked draft is built only with --films-draft, so a film
  // awaiting review never reaches the published site.
  flags: ["--films-draft"],
  // Both figures are on one page: goodhart-overopt takes pointer input (a tap on
  // the plot sets the pressure d), op-goodhart-tails does not.
  large: {
    pointer: "en/foundations/10-optimization-pressure.html#fig-op-overopt-bon", param: "d",
    plain: "en/foundations/10-optimization-pressure.html#fig-op-selection",
  },
  hooks: [{ source: readerText }, films()],
});
