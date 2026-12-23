// The page at the root of a book with an English and a Chinese edition. It has no text of
// its own and opens an edition in the reader's language: the last choice the reader made on
// the same site (`lang` in localStorage, beside the shared `theme`), then the first of the
// browser's languages that is English or Chinese, then English. WeChat's browser gets
// Chinese. Without scripts, it opens the first edition.

import type { Lang } from "./i18n.ts";

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const OPEN_EDITION = `(function () {
  var l = null;
  try { l = localStorage.getItem("lang"); } catch (e) {}
  if (l !== "zh" && l !== "en") {
    var first = (navigator.languages || [navigator.language || ""]).filter(function (s) { return /^(zh|en)\\b/i.test(s); })[0] || "en";
    l = /MicroMessenger/i.test(navigator.userAgent) || /^zh/i.test(first) ? "zh" : "en";
  }
  location.replace(l + "/index.html");
})();`;

// The editions in the book's order. The refresh stands near the start of the page, where the
// checks look for it to pass over a page that only forwards.
export function rootPage(editions: Array<{ lang: Lang; title: string }>): string {
  return `<!doctype html><meta charset="utf-8"><title>${editions.map((e) => esc(e.title)).join(" · ")}</title><noscript><meta http-equiv="refresh" content="0; url=${editions[0].lang}/index.html"></noscript>
<script>${OPEN_EDITION}</script>
${editions.map((e) => `<link rel="alternate" hreflang="${e.lang}" href="${e.lang}/index.html">`).join("")}
${editions.map((e) => `<p><a href="${e.lang}/index.html" lang="${e.lang}">${esc(e.title)}</a></p>`).join("")}
`;
}
