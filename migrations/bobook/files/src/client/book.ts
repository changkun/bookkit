// What this book adds to the page script (book.config.ts, client).

// The landing page's cover runs the optimization loop it depicts.
export function mount() {
  const cover = document.querySelector<HTMLElement>(".book-cover");
  if (cover) import("./cover-live.ts").then((m) => m.startCover(cover)).catch(() => {});
}
