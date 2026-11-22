// Where bookkit's build calls into this book (book.config.ts lists these hooks):
// the brief's labels on the landing page and the part pages, the chapter films,
// the reading routes, and the exercise scripts published beside the pages.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { crc32, deflateRawSync } from "node:zlib";
import type { EditionRender, Hooks } from "bookkit/config.ts";
import type { Page } from "bookkit/pipeline/book.ts";
import type { Lang } from "bookkit/pipeline/i18n.ts";
import type { ChapterEnv } from "bookkit/pipeline/markdown.ts";
import { checkFilm, filmBlock, filmName, filmRegistrySource, loadFilms } from "./films/registry.ts";
import type { FilmDef } from "./films/kit.ts";
import type { FilmMeta } from "./films/assemble.ts";

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const stripTags = (s: string) => s.replace(/<annotation[\s\S]*?<\/annotation>/g, "").replace(/<span class="katex-mathml">[\s\S]*?<\/span>(?=<span class="katex-html")/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

// The landing page's and a part page's brief speak for the book or the part, not a chapter.
export function briefLabels(): Hooks {
  return {
    briefBox(box, p, ed) {
      if (ed.lang !== "zh" || (p.kind !== "index" && p.kind !== "part")) return box;
      const { ui } = ed;
      const who = p.kind === "index" ? ["本书导读", "全书问题"] : ["本部分导读", "本部分问题"];
      return box.replace(`>${ui.brief.head}<`, `>${who[0]}<`).replace(`aria-label="${ui.brief.head}"`, `aria-label="${who[0]}"`).replace(`>${ui.brief.rows.question}<`, `>${who[1]}<`);
    },
  };
}

// ---- Chapter films -------------------------------------------------------------

// What a chapter's film is told about its chapter: number, title, question,
// numbered sections, and the next chapter, all as plain text.
function filmMeta(p: Page, env: ChapterEnv, ed: EditionRender): FilmMeta {
  const { titles, md } = ed;
  const pages = ed.book.pages;
  const plain = (s: string) => stripTags(s).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
  const sections: Record<string, string> = {};
  for (const t of env.toc) if (t.level === 2 && t.num && t.inline) sections[t.num] = plain(md.renderer.renderInline(t.inline.children, md.options, env));
  const q = (p.meta.brief as { question?: string[] } | undefined)?.question?.[0] ?? "";
  const i = pages.indexOf(p);
  const next = pages.slice(i + 1).find((x) => x.kind === "chapter");
  return {
    n: p.num, title: plain(titles.get(p.href) ?? ""), question: q.replace(/\s*[（(]?@sec-[\w-]+[）)]?/g, ""), sections,
    next: next ? `第 ${next.num} 章　${plain(titles.get(next.href) ?? "")}` : undefined,
  };
}

export function films(): Hooks {
  let all = new Map<string, FilmDef>();
  const metas = new Map<string, FilmMeta>();
  return {
    async setup(ctx) {
      all = await loadFilms(ctx.errors);
    },
    // The chapter's film goes right after its brief.
    page(r, ed) {
      const { page: p, env } = r;
      const film = p.kind === "chapter" ? all.get(filmName(p.num)) : undefined;
      if (!film || !r.brief) return;
      const meta = filmMeta(p, env, ed);
      env.errors.push(...checkFilm(film, meta));
      metas.set(film.chapter, meta);
      // The query changes whenever the file does, so a browser or the CDN never keeps playing an old render.
      const mp4 = process.env.FILMS ? join(process.env.FILMS, `${film.chapter}.mp4`) : "";
      const stamp = mp4 && existsSync(mp4) ? createHash("sha256").update(`${statSync(mp4).size}:${statSync(mp4).mtimeMs}`).digest("hex").slice(0, 8) : "";
      const video = stamp ? `@@ROOT@@films/${film.chapter}.mp4?v=${stamp}` : undefined;
      const marker = '<section class="brief"';
      const at = r.body.indexOf(marker);
      const end = at >= 0 ? r.body.indexOf("</section>", at) : -1;
      r.body = end >= 0 ? r.body.slice(0, end + 10) + "\n" + filmBlock(film, meta, video) + r.body.slice(end + 10) : r.body.replace(/<\/h1>\n/, (h: string) => h + filmBlock(film, meta, video));
    },
    // The page tools/films.ts photographs: one film at a time, chosen by the hash,
    // always in the light theme.
    write(ctx) {
      if (!metas.size) return;
      const json = JSON.stringify(Object.fromEntries(metas)).replace(/</g, "\\u003c");
      writeFileSync(`${ctx.out}/assets/film-frame.html`, `<!doctype html><html lang="zh" data-theme="light"><meta charset="utf-8"><title>film</title>
<link rel="stylesheet" href="book.css"><body class="film-frame-page"><div class="film-frame"></div>
<script type="application/json" id="film-meta">${json}</script><script type="module" src="main.js"></script>\n`);
    },
    // The page script imports each film lazily, so one is downloaded only when someone presses play.
    virtual: {
      "film-registry": () => ({ contents: filmRegistrySource(new Set(all.keys())), resolveDir: "src/films" }),
    },
  };
}

// ---- Reading routes --------------------------------------------------------------

const ROUTES: Record<Lang, string> = { en: "Routes", zh: "路线" }; // label before a chapter's reading routes

// The front matter's `routes: [全部, 最短路线]` names the reading routes a chapter
// belongs to; `route_note` adds a remark. They show right below the title (and
// above the brief), and the landing page marks the chapters of the shortest route.
export function routes(): Hooks {
  const of = (p: Page) => (p.meta.routes as string[] | undefined) ?? [];
  return {
    page(r, ed) {
      const p = r.page;
      if (!of(p).length) return;
      const cls = (x: string) => (/最短/.test(x) ? " route-short" : /仅研究/.test(x) ? " route-research" : /实验/.test(x) ? " route-lab" : "");
      const pills = of(p).map((x) => `<span class="route-pill${cls(x)}">${esc(x)}</span>`).join("");
      const line = `<p class="routes"><span class="routes-label">${esc(ROUTES[ed.lang])}</span>${pills}${p.meta.route_note ? `<span class="route-note">${esc(p.meta.route_note as string)}</span>` : ""}</p>\n`;
      r.body = r.body.replace(/<\/h1>\n/, (h: string) => h + line);
    },
    tocEntry: (c) => of(c).some((x) => /最短/.test(x)) ? `<span class="bt-short" title="最短路线" aria-label="最短路线"></span>` : "",
  };
}

// ---- Exercise scripts --------------------------------------------------------------

// The chapters tell readers to run `python3 tools/exercises/chNN_*.py`, and the
// repository is private, so the scripts are published at that same path next to the pages, every
// mention of one inside <code> links to it, and tools/exercises.zip unpacks to tools/exercises/ so
// the commands work as printed.
const EXERCISE_DIR = "tools/exercises";

export function exercises(): Hooks {
  const files = existsSync(EXERCISE_DIR) ? new Set(readdirSync(EXERCISE_DIR).filter((f) => /^ch\d\d_[a-z0-9_]+\.py$/.test(f))) : new Set<string>();
  return {
    html: (html) => html.replace(/<code([^>]*)>([\s\S]*?)<\/code>/g, (_m, attrs: string, inner: string) =>
      `<code${attrs}>${inner.replace(/tools\/exercises\/(ch\d\d_[a-z0-9_]+\.py)/g, (path: string, f: string) => files.has(f) ? `<a href="@@ROOT@@${path}">${path}</a>` : path)}</code>`),
    write(ctx) {
      if (!files.size) return;
      const names = [...files].sort();
      mkdirSync(`${ctx.out}/${EXERCISE_DIR}`, { recursive: true });
      for (const f of names) cpSync(`${EXERCISE_DIR}/${f}`, `${ctx.out}/${EXERCISE_DIR}/${f}`);
      writeFileSync(`${ctx.out}/${EXERCISE_DIR}.zip`, zip(names.map((f) => ({ name: `${EXERCISE_DIR}/${f}`, data: readFileSync(`${EXERCISE_DIR}/${f}`) }))));
    },
  };
}

// A minimal deflate zip with a fixed date, so the same scripts always give the same archive.
function zip(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const DATE = ((2026 - 1980) << 9) | (11 << 5) | 16;
  const parts: Buffer[] = [], central: Buffer[] = [];
  let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8"), body = deflateRawSync(e.data), crc = crc32(e.data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(DATE, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(e.data.length, 22);
    h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(0x031e, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(DATE, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(e.data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE((0o100644 << 16) >>> 0, 38); c.writeUInt32LE(off, 42);
    parts.push(h, name, body); central.push(c, name);
    off += h.length + name.length + body.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, dir, end]);
}
