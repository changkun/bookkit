// The theme button of the site header.
//
// The root's data-theme says which theme the page is in, "light" or "dark";
// a page opens light until the reader chooses (the inline script in the head
// sets the attribute before the first paint). A click changes to the other
// one and keeps the choice in localStorage under "theme", the key the other
// pages of changkun.de share, so a choice made here holds there and the
// other way round. The button shows what a click leads to: the moon on a
// light page, the sun on a dark one (styles/book.css).

type Theme = "light" | "dark";

const stored = (): Theme => {
  try { return localStorage.getItem("theme") === "dark" ? "dark" : "light"; } catch { return "light"; }
};

export function mountThemeButton() {
  const button = document.querySelector<HTMLButtonElement>(".theme-toggle");
  if (!button) return;
  const root = document.documentElement;
  button.addEventListener("click", () => {
    const t: Theme = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = t;
    try { localStorage.setItem("theme", t); } catch { /* private mode */ }
  });
  // Another tab of the site, or another page that shares the key, changed it.
  addEventListener("storage", (e) => {
    if (e.key === "theme") root.dataset.theme = stored();
  });
}
