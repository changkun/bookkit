// What this book tells bookkit (the engine in ../bookkit; its README documents every key).
// The structure of the book is zh/book.yml; this file holds the rest.

import { defineBook } from "bookkit/config.ts";
import { briefLabels, exercises, films, routes } from "./src/hooks.ts";

export default defineBook({
  bookkit: "v0.1.0",
  stylesheet: "src/styles/book.css",
  cover: "src/cover.ts",
  client: "src/films/player.ts",
  // The page script names the engine's modules as this book's own copy of them was named
  // (src/figures/lib/svg.ts), so every chunk keeps the file name it had before the book moved
  // onto bookkit. Dropping the key renames the chunks once and changes nothing else.
  engineAt: "src",
  // A brief opens with the one question the page answers; it needs no pointer. The
  // other rows are maps into the page, so each of their bullets points at a section.
  brief: { rows: ["question", "ideas", "evidence", "open"], unpointed: ["question"] },
  callouts: {
    evidence: { label: "Evidence and assumptions" },
    hint: { label: "Hint", collapsed: true },
  },
  // A chapter, appendix, or part title carries its number on a line above it.
  titleNumber: true,
  i18n: {
    zh: {
      callout: { evidence: "证据与前提", hint: "提示" },
      brief: { head: "本章导读", rows: { question: "本章问题" } },
    },
  },
  // The exercise scripts are published with the site, so a change to one rebuilds it.
  watch: ["tools/exercises"],
  // goodhart-overopt takes pointer input (a tap on the plot sets the pressure d);
  // ml-gd-valley does not. Each page here has one figure.
  large: {
    pointer: "zh/adaptation/23-overoptimization.html#fig-23-overopt", param: "d",
    plain: "zh/prereq/02-tools.html#fig-2-gd-valley",
  },
  hooks: [briefLabels(), films(), routes(), exercises()],
});
