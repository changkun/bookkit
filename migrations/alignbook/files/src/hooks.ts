// Where bookkit's build calls into this book (book.config.ts lists these
// hooks): the drafting markers readers do not see, and the chapter films. A
// chapter's film goes right below its brief; each is checked against its
// chapter's text and the other pages its scenes quote, so the check runs once
// every page of the edition is rendered.

import type { EditionRender, Hooks } from "bookkit/config.ts";
import type { Page } from "bookkit/pipeline/book.ts";
import { partName, type Lang } from "bookkit/pipeline/i18n.ts";
import type { ChapterEnv } from "bookkit/pipeline/markdown.ts";
import { checkFilm, filmBlock, filmId, filmRegistrySource, loadFilms, norm, pageText } from "./films/registry.ts";
import type { FilmDef, FilmMeta, FilmUI } from "./films/kit.ts";

// The drafting marker that opens a field's part, "**From economics** (field: economics).",
// lets the field guide and the synthesis find each part in the source. Readers see only the
// lead-in, "**From economics.**".
export function readerText(src: string): string {
  return src.replace(/\*\*([Ff]rom [^*\n]+?)\*\*\s+\(field:\s[^)]+\)\./g, "**$1.**")
    .replace(/\*\*([Ff]rom [^*\n]+?)\*\*\s+\(field:\s[^)]+\)/g, "**$1**")
    .replace(/\s\(field:\s[^)]+\)/g, "");
}

// A chapter film's own words, in each edition's language.
export const FILM_UI: Record<Lang, FilmUI> = {
  en: {
    groups: { evidence: "Evidence", open: "Open" }, schematic: "Schematic, not data", film: "Film",
    silent: "silent; the words are on screen.", play: "Play", pause: "Pause", prev: "Previous scene",
    next: "Next scene", restart: "Restart", full: "Full screen", transcript: "Transcript", statusIn: "Status of the evidence:",
  },
  zh: {
    groups: { evidence: "证据", open: "未决" }, schematic: "示意，并非数据", film: "视频",
    silent: "无声，文字在画面中。", play: "播放", pause: "暂停", prev: "上一幕",
    next: "下一幕", restart: "重新开始", full: "全屏", transcript: "文字稿", statusIn: "证据现状：",
  },
};

const stripTags = (s: string) => s.replace(/<annotation[\s\S]*?<\/annotation>/g, "").replace(/<span class="katex-mathml">[\s\S]*?<\/span>(?=<span class="katex-html")/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

// What a chapter's film is told about its chapter: the crumb, the title, the
// brief's evidence and open bullets for the ledger, the numbered sections,
// and the labels of the works it cites.
function filmMeta(def: FilmDef, p: Page, env: ChapterEnv, ed: EditionRender): FilmMeta {
  const { lang, titles, labelsByKey, md } = ed;
  const brief = (p.meta.brief ?? {}) as Record<string, unknown>;
  const ledger = (["evidence", "open"] as const).flatMap((row) => (Array.isArray(brief[row]) ? brief[row] as string[] : []).map((b) => ({
    row, label: /^\*\*([^*:]+):\*\*/.exec(b)?.[1] ?? "", sec: /@(sec-[\w-]+)/.exec(b)?.[1] ?? "",
  })));
  // A subsection has no number of its own; the film names the numbered section that holds it.
  const sections: FilmMeta["sections"] = {};
  let parent: { num: string; title: string } | undefined;
  for (const t of env.toc) {
    if (t.level === 2) parent = t.num ? { num: t.num, title: stripTags(t.inline ? md.renderer.renderInline(t.inline.children, md.options, env) : "") } : undefined;
    if (parent) sections[t.id] = parent;
  }
  const keys = new Set(def.scenes.flatMap((s) => s.cites ?? []));
  const cites = Object.fromEntries([...keys].filter((k) => labelsByKey.has(k)).map((k) => [k, `${labelsByKey.get(k)!.authors} ${labelsByKey.get(k)!.year}`]));
  const status = Object.entries(sections).find(([, s]) => /^settled, contested, missing$/i.test(s.title.trim()))?.[0];
  const kicker = p.part ? `${partName(lang, p.part.num)}: ${p.part.title}` : "";
  const pages = Object.fromEntries([...new Set(def.scenes.flatMap((s) => s.from ?? []))].map((h) => [h, stripTags(titles.get(h) ?? h)]));
  return { id: filmId(def.chapter), kicker, title: stripTags(titles.get(p.href) ?? ""), ledger, pages, sections, cites, status, ui: FILM_UI[lang] };
}

export function films(): Hooks {
  let all = new Map<string, FilmDef>();
  return {
    async setup(ctx) {
      all = await loadFilms(ctx.errors, ctx.has("--films-draft"));
    },
    edition(ed) {
      if (ed.lang !== "en" || !all.size) return;
      const pages = new Map([...ed.rendered].map(([href, r]) => [href, `${pageText(r.body)} ${norm(ed.book.pages.find((q) => q.href === href)?.meta.synopsis ?? "")}`]));
      for (const { p, env } of ed.parsed) {
        const def = all.get(p.file.replace(/^en\//, "").replace(/\.md$/, ""));
        if (!def) continue;
        const r = ed.rendered.get(p.href)!;
        const meta = filmMeta(def, p, env, ed);
        env.errors.push(...checkFilm(def, meta, pages.get(p.href)!, pages));
        if (!/<section class="brief"/.test(r.body)) { env.errors.push(`${p.file}: the film goes below the brief, and the page has none`); continue; }
        r.body = r.body.replace(/<section class="brief"[\s\S]*?<\/section>\n/, (m: string) => m + filmBlock(def, meta));
      }
    },
    // The page script imports each film lazily, so one is downloaded only when someone plays it.
    virtual: {
      "film-registry": () => ({ contents: filmRegistrySource(new Set([...all.values()].map((f) => filmId(f.chapter)))), resolveDir: "src/films" }),
    },
  };
}
