// A page's brief: the "In brief" box at the top of a chapter, a part page, and
// the landing page. The front matter holds it as up to three lists of
// one-sentence bullets, each ending with a pointer to the section that
// develops it:
//
//   brief:
//     ideas: ["Recognition bounds the gap between measured and deployed rates (@sec-ea-mechanism)."]
//     evidence: ["Settled: models tell tests from use above chance (@sec-ea-recognition)."]
//     open: ["Crux: whether awareness tracks the overseer or the test (@sec-ea-observer-tracking)."]
//
// Bullets are parsed with their page, so they are checked like its prose, and
// rendered once every label in the book is known. They carry no citations:
// they point at sections, and the sections carry the citations. Pointers
// render compactly: "§37.2" for a section, "Ch. 37" for a chapter.
//
// The rows are the book's choice (config key `brief`): the default is ideas,
// evidence, open; a book may add others, such as a `question` row that states
// the page's one question and points nowhere.

import type { ChapterEnv } from "./markdown.ts";
import type { UI } from "./i18n.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export const BRIEF_ROWS: readonly string[] = ["ideas", "evidence", "open"];
export type BriefRow = string;
export type ParsedBrief = Array<{ row: BriefRow; items: Any[] }>;

export interface BriefOptions {
  rows?: readonly string[]; // the rows a brief may have, in the order they are shown
  unpointed?: readonly string[]; // rows whose bullets need no pointer at a section
}

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Parse the front matter's brief, reporting a malformed one, a citation, or a
// bullet that points nowhere as errors of the page.
export function parseBrief(brief: unknown, md: Any, env: ChapterEnv, o: BriefOptions = {}): ParsedBrief | undefined {
  const rows = o.rows ?? BRIEF_ROWS;
  const unpointed = o.unpointed ?? [];
  const file = env.ch.file;
  if (!brief || typeof brief !== "object" || Array.isArray(brief)) {
    env.errors.push(`${file}: brief must map ${rows.join(", ")} to lists of bullets`);
    return undefined;
  }
  const out: ParsedBrief = [];
  for (const key of Object.keys(brief)) {
    if (!rows.includes(key)) env.errors.push(`${file}: brief has an unknown row "${key}" (use ${rows.join(", ")})`);
  }
  for (const row of rows) {
    const items = (brief as Record<string, unknown>)[row];
    if (items === undefined) continue;
    if (!Array.isArray(items) || !items.length || items.some((s) => typeof s !== "string" || !s.trim())) {
      env.errors.push(`${file}: brief.${row} must be a non-empty list of quoted strings`);
      continue;
    }
    const parsed = items.map((s: string) => {
      const cites = env.cites.length;
      const children = md.parseInline(s.trim(), env)[0].children as Any[];
      if (env.cites.length > cites) {
        env.cites.length = cites;
        env.errors.push(`${file}: brief.${row} cites a work; point at the section that cites it instead: "${s.slice(0, 60)}"`);
      }
      if (!unpointed.includes(row) && !children.some((t) => t.type === "xref" || t.type === "xref_list")) {
        env.errors.push(`${file}: brief.${row} bullet points at no section: "${s.slice(0, 60)}"`);
      }
      return children;
    });
    out.push({ row, items: parsed });
  }
  if (!out.some((r) => r.row === "ideas")) env.errors.push(`${file}: brief has no ideas`);
  return out;
}

export function renderBrief(brief: ParsedBrief, md: Any, env: ChapterEnv, ui: UI): string {
  env.compactRefs = true;
  const rows = brief.map(({ row, items }) => {
    const lis = items.map((children) => `<li>${md.renderer.renderInline(children, md.options, env)}</li>`).join("");
    return `<dt>${esc(ui.brief.rows[row] ?? row)}</dt><dd><ul>${lis}</ul></dd>`;
  }).join("");
  env.compactRefs = false;
  return `<section class="brief" aria-label="${esc(ui.brief.head)}"><p class="brief-head">${esc(ui.brief.head)}</p><dl class="brief-rows">${rows}</dl></section>\n`;
}
