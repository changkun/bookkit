// The words the build puts on pages, in each edition's language. Chapter text
// is translated in the Markdown; this file covers what the pipeline writes
// itself: callout labels, cross-reference names, the page shell, reference
// lists. Chinese places the number inside the phrase ("第 3 章", "图 3.1"),
// so names that carry a number are templates, not words.
//
// A book replaces any of these words with the `i18n` key of its config
// (extendUI), and keeps the words of its own features (a film player, say) in
// its own code.

export type Lang = "en" | "zh";

// A book may open with a part zero (book.yml, first_part: 0).
const ROMAN = ["0", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const ZH_NUM = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];

// "Part II" / "第二部分". Parts are numbered with Roman numerals in the book.
export function partName(lang: Lang, roman: string): string {
  if (lang === "en") return `Part ${roman}`;
  const i = ROMAN.indexOf(roman);
  return `第${i >= 0 ? ZH_NUM[i] : roman}部分`;
}

type Num = (n: string) => string;

export interface UI {
  callout: Record<string, string>;
  // Numbered things, as a cross-reference names them.
  kind: Record<string, Num>;
  chapter: Num;
  appendix: Num;
  section: Num;
  equation: Num;
  figure: Num;
  // Page shell.
  onThisPage: string;
  chapterNav: string;
  skip: string;
  toc: string;
  search: string;
  theme: string;
  bookContents: string;
  appendices: string;
  bibliography: string;
  source: string; // link to the repository
  reportIssue: string; // link that opens a prefilled issue for the page
  status: Record<string, [string, string]>;
  untranslated: string;
  otherEdition: { label: string; title: string };
  // Reference lists.
  citedInSection: (where: string) => string;
  theIntroduction: string;
  thisSection: string;
  citedIn: string;
  references: string;
  chaptersInPart: string;
  brief: { head: string; rows: Record<string, string> }; // rows by name; a book's config says which rows it uses
  referencesForPart: (part: string) => string;
  worksInPart: (n: number) => string;
  chapterShort: Num;
  notWritten: string;
  contents: string;
  filterBib: (n: number) => string;
  jumpToLetter: string;
  filterBibLabel: string;
  pagerLabel: (kind: string, num: string, title: string, partRoman?: string) => string;
  evidence: Record<string, string>;
  and: string;
  etAl: string; // in running text: "Lin 等人（2022）"
  etAlParen: string; // inside parentheses and lists: "（Lin 等，2022）"
  eqSuppressed: (n: string) => string; // a bare equation number, "(3.2)" / "（3.2）"
  // A page that shows a source file (pipeline/sources.ts).
  sourceFile: { onGitHub: string; lines: (n: number) => string; binary: string; linkedFrom: string };
  // The site header and footer of a book of plain notes (pipeline/layout.ts).
  site: { repo: string; themeLabel: string; light: string; dark: string; system: string; pageSource: string; series: (name: string) => string };
  zoom: { open: string }; // a figure that opens large (the overlay's own words are in client/zoom.ts)
}

export const UI: Record<Lang, UI> = {
  en: {
    callout: {
      definition: "Definition", theorem: "Theorem", lemma: "Lemma", proposition: "Proposition", corollary: "Corollary",
      example: "Example", exercise: "Exercise", algorithm: "Algorithm", table: "Table", solution: "Solution",
      proof: "Proof", derivation: "Derivation", note: "Note", aside: "Going deeper", pitfall: "Pitfall",
      keyidea: "Key idea", frontier: "Research status", recap: "Recap", code: "In code",
    },
    kind: {
      fig: (n) => `Figure ${n}`, tbl: (n) => `Table ${n}`, def: (n) => `Definition ${n}`, thm: (n) => `Theorem ${n}`,
      lem: (n) => `Lemma ${n}`, prop: (n) => `Proposition ${n}`, cor: (n) => `Corollary ${n}`, ex: (n) => `Example ${n}`,
      exr: (n) => `Exercise ${n}`, alg: (n) => `Algorithm ${n}`,
    },
    chapter: (n) => `Chapter ${n}`,
    appendix: (n) => `Appendix ${n}`,
    section: (n) => `Section ${n}`,
    equation: (n) => `Equation (${n})`,
    figure: (n) => `Figure ${n}`,
    onThisPage: "On this page",
    chapterNav: "Chapter navigation",
    skip: "Skip to content",
    toc: "Table of contents",
    search: "Search the book",
    theme: "Switch light or dark theme",
    bookContents: "Book contents",
    appendices: "Appendices",
    bibliography: "Bibliography",
    source: "Source on GitHub",
    reportIssue: "Report an issue with this page",
    status: {
      outline: ["Outline", "headings and sources only; the prose is not written yet"],
      draft: ["Draft", "complete but not yet reviewed; expect revisions"],
      review: ["In review", "being checked"],
    },
    untranslated: "",
    otherEdition: { label: "中文", title: "Read this page in Chinese" },
    citedInSection: (where) => `Sources cited in ${where}`,
    theIntroduction: "the introduction",
    thisSection: "this section",
    citedIn: "Cited in",
    references: "References",
    chaptersInPart: "Chapters in this part",
    brief: { head: "In brief", rows: { question: "Question", ideas: "Ideas", evidence: "Evidence", open: "Open" } },
    referencesForPart: (part) => `References for ${part}`,
    worksInPart: (n) => `${n} works cited across this part's chapters.`,
    chapterShort: (n) => `Ch. ${n}`,
    notWritten: "not written yet",
    contents: "Contents",
    filterBib: (n) => `Filter ${n} works by author, title, venue, or year`,
    jumpToLetter: "Jump to letter",
    filterBibLabel: "Filter the bibliography",
    pagerLabel: (kind, num, title, roman) => `${kind === "part" ? `Part ${roman}: ` : num ? `${num}. ` : ""}${title}`,
    evidence: {
      "peer-reviewed": "", preprint: "preprint", "working-paper": "working paper", workshop: "workshop paper",
      book: "", thesis: "thesis", software: "software", other: "non-peer-reviewed",
    },
    and: "and",
    etAl: "et al.",
    etAlParen: "et al.",
    eqSuppressed: (n) => `(${n})`,
    sourceFile: { onGitHub: "View on GitHub", lines: (n) => `${n} line${n === 1 ? "" : "s"}`, binary: "This file is not text; it is not shown here.", linkedFrom: "Linked from" },
    site: { repo: "Repository on GitHub", themeLabel: "Theme", light: "Light theme", dark: "Dark theme", system: "Follow the system's theme", pageSource: "Source of this page", series: (name) => `Series: ${name}` },
    zoom: { open: "Open the figure large" },
  },
  zh: {
    callout: {
      definition: "定义", theorem: "定理", lemma: "引理", proposition: "命题", corollary: "推论",
      example: "例", exercise: "习题", algorithm: "算法", table: "表", solution: "解答",
      proof: "证明", derivation: "推导", note: "注", aside: "深入一步", pitfall: "易错点",
      keyidea: "要点", frontier: "研究现状", recap: "回顾", code: "代码实现",
    },
    kind: {
      fig: (n) => `图 ${n}`, tbl: (n) => `表 ${n}`, def: (n) => `定义 ${n}`, thm: (n) => `定理 ${n}`,
      lem: (n) => `引理 ${n}`, prop: (n) => `命题 ${n}`, cor: (n) => `推论 ${n}`, ex: (n) => `例 ${n}`,
      exr: (n) => `习题 ${n}`, alg: (n) => `算法 ${n}`,
    },
    chapter: (n) => `第 ${n} 章`,
    appendix: (n) => `附录 ${n}`,
    section: (n) => `第 ${n} 节`,
    equation: (n) => `式（${n}）`,
    figure: (n) => `图 ${n}`,
    onThisPage: "本页内容",
    chapterNav: "章节导航",
    skip: "跳到正文",
    toc: "目录",
    search: "搜索本书",
    theme: "切换浅色或深色主题",
    bookContents: "全书目录",
    appendices: "附录",
    bibliography: "参考文献",
    source: "GitHub 源码",
    reportIssue: "报告本页的问题",
    status: {
      outline: ["提纲", "仅有标题与资料来源，正文尚未写成"],
      draft: ["草稿", "内容完整但尚未审校，可能还会修改"],
      review: ["审校中", "正在核对"],
    },
    untranslated: "本页尚未译成中文，以下为英文原文。",
    otherEdition: { label: "EN", title: "Read this page in English" },
    citedInSection: (where) => `${where}引用的文献`,
    theIntroduction: "引言",
    thisSection: "本节",
    citedIn: "引用于",
    references: "参考文献",
    chaptersInPart: "本部分各章",
    brief: { head: "提要", rows: { question: "问题", ideas: "要点", evidence: "证据", open: "未决" } },
    referencesForPart: (part) => `${part}参考文献`,
    worksInPart: (n) => `本部分各章共引用 ${n} 篇文献。`,
    chapterShort: (n) => `第 ${n} 章`,
    notWritten: "尚未写成",
    contents: "目录",
    filterBib: (n) => `按作者、标题、出处或年份筛选 ${n} 篇文献`,
    jumpToLetter: "按首字母跳转",
    filterBibLabel: "筛选参考文献",
    pagerLabel: (kind, num, title, roman) => `${kind === "part" ? `${partName("zh", roman ?? "")}：` : kind === "chapter" ? `第 ${num} 章 ` : kind === "appendix" ? `附录 ${num} ` : ""}${title}`,
    evidence: {
      "peer-reviewed": "", preprint: "预印本", "working-paper": "工作论文", workshop: "研讨会论文",
      book: "", thesis: "学位论文", software: "软件", other: "非同行评审",
    },
    and: "与",
    etAl: "等人",
    etAlParen: "等",
    eqSuppressed: (n) => `（${n}）`,
    sourceFile: { onGitHub: "在 GitHub 上查看", lines: (n) => `${n} 行`, binary: "该文件不是文本，此处不显示。", linkedFrom: "引用于" },
    site: { repo: "GitHub 仓库", themeLabel: "主题", light: "浅色主题", dark: "深色主题", system: "跟随系统主题", pageSource: "本页源文件", series: (name) => `系列：${name}` },
    zoom: { open: "放大查看图片" },
  },
};

// Replace words with a book's own. The override has the shape of UI with any
// part left out; nested records are merged, everything else is replaced. The
// table is shared by every module of the pipeline, so this runs once, before
// any page is parsed.
export function extendUI(over: Partial<Record<Lang, unknown>> | undefined): void {
  const merge = (into: Record<string, unknown>, from: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(from)) {
      const cur = into[k];
      if (v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" && !Array.isArray(cur)) merge(cur as Record<string, unknown>, v as Record<string, unknown>);
      else if (v !== undefined) into[k] = v;
    }
  };
  for (const lang of Object.keys(over ?? {}) as Lang[]) {
    if (!UI[lang]) throw new Error(`i18n: no edition language "${lang}"`);
    merge(UI[lang] as unknown as Record<string, unknown>, (over![lang] ?? {}) as Record<string, unknown>);
  }
}
