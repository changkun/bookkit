// A book that uses the engine's stylesheet sets its look with tokens: the CSS
// custom properties styles/book.css defines on :root (README.md lists them).
//
//   theme: { accent: "#0f6b5c", "accent-ink": "#0b5347", dark: { accent: "#7fd1c1" } }
//
// The values are appended to the stylesheet, after its defaults: the plain
// keys for the light theme, `dark` for the dark one (the system's, unless the
// reader chose light, or the reader's own choice). A token the book leaves out
// keeps the engine's value in that theme.

import type { Theme } from "../config.ts";

const NAME = /^[a-z][a-z0-9-]*$/;

function block(tokens: Record<string, string>, indent: string): string {
  return Object.entries(tokens).map(([k, v]) => {
    if (!NAME.test(k)) throw new Error(`theme: "${k}" is not a token name (write it without the leading --)`);
    if (/[;{}]/.test(v)) throw new Error(`theme: the value of ${k} must be one CSS value, got "${v}"`);
    return `${indent}--${k}: ${v};`;
  }).join("\n");
}

export function themeCss(theme: Theme | undefined): string {
  if (!theme) return "";
  const light = Object.fromEntries(Object.entries(theme).filter(([k, v]) => k !== "dark" && typeof v === "string")) as Record<string, string>;
  const dark = theme.dark ?? {};
  let css = "";
  if (Object.keys(light).length) css += `:root {\n${block(light, "  ")}\n}\n`;
  if (Object.keys(dark).length) {
    css += `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) {\n${block(dark, "    ")}\n  }\n}\n:root[data-theme="dark"] {\n${block(dark, "  ")}\n}\n`;
  }
  return css ? `\n/* The book's theme (book.config.ts). */\n${css}` : "";
}
