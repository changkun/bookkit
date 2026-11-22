// The theme switch of the site header: light, dark, or the system's.
//
// The root's data-theme says which: "light", "dark", or "system" (the
// stylesheet reads anything but "light" as "dark when the system is"). The
// choice is kept in localStorage. "theme" is the key the other pages of
// changkun.de share; their switch has two states and takes any value but
// "dark" for light, so only "light" and "dark" are ever written there. To
// follow the system, "theme" is removed (those pages then follow the system
// too) and a key of this header's own, "theme-system", is set. A later choice
// of light or dark, made here or on one of those pages, sets "theme" again
// and wins. A page opens light until the reader chooses (the inline script in
// the head sets the attribute before the first paint).

type Theme = "light" | "dark" | "system";

const stored = (): Theme => {
  try {
    const t = localStorage.getItem("theme");
    return t === "dark" || t === "light" ? t : localStorage.getItem("theme-system") ? "system" : "light";
  } catch { return "light"; }
};

export function mountThemeSwitch() {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>(".theme-switch [data-theme-set]")];
  if (!buttons.length) return;
  const root = document.documentElement;
  const current = (): Theme => (root.dataset.theme === "dark" || root.dataset.theme === "system" ? root.dataset.theme : "light");
  const paint = () => { for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.themeSet === current())); };
  for (const b of buttons) {
    b.addEventListener("click", () => {
      const t = b.dataset.themeSet as Theme;
      root.dataset.theme = t;
      try {
        if (t === "system") { localStorage.removeItem("theme"); localStorage.setItem("theme-system", "1"); }
        else { localStorage.setItem("theme", t); localStorage.removeItem("theme-system"); }
      } catch { /* private mode */ }
      paint();
    });
  }
  // Another tab of the site, or another page that shares the key, changed it.
  addEventListener("storage", (e) => {
    if (e.key !== "theme" && e.key !== "theme-system") return;
    root.dataset.theme = stored();
    paint();
  });
  paint();
}
