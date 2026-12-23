// Tests for the Markdown dialect: citations, cross-references, equations,
// callouts, figure blocks, and the BibTeX reader. The figure is the test
// book's (test/fixtures/classic/src/figures/demo-wave.ts).

import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { createMarkdown, newEnv, type Label, type MdOptions } from "../pipeline/markdown.ts";
import { parseBib, people } from "../pipeline/bib.ts";
import { citeLabels, workTitleHtml, type Bib } from "../pipeline/cite.ts";
import { keepMathMarks, keepShortCells, tightenCjkSpaces } from "../pipeline/cjk.ts";
import { parseBrief, renderBrief } from "../pipeline/brief.ts";
import { UI, extendUI, partName } from "../pipeline/i18n.ts";
import { loadFigures } from "../figures/registry.ts";

const bibSrc = `
@article{chu2005preference,
  author = {Chu, Wei and Ghahramani, Zoubin},
  title = {Preference Learning with Gaussian Processes},
  year = {2005},
  journal = {ICML},
  url = {https://doi.org/10.1145/1102351.1102369},
  evidence = {peer-reviewed}
}
@misc{lin2022a,
  author = {Lin, Zhiyuan and others},
  title = {A},
  year = {2022},
  url = {https://example.org/a},
  evidence = {preprint}
}
@misc{lin2022b,
  author = {Lin, Zhiyuan and others},
  title = {B},
  year = {2022},
  url = {https://example.org/b},
  evidence = {preprint}
}`;

const bib: Bib = new Map(parseBib(bibSrc).map((e) => [e.key, e]));
const figures = await loadFigures([], join(import.meta.dirname, "fixtures/classic/src/figures"));

function render(src: string, labels = new Map<string, Label>(), more: Partial<MdOptions> = {}) {
  const md = createMarkdown({ bib, figures, lang: "en", ...more });
  const env = newEnv({ num: "3", kind: "chapter", href: "en/x/03.html", file: "test.md" }, labels);
  const tokens = md.parse(src, env);
  env.citeLabels = citeLabels(bib, env.cites);
  const html = md.renderer.render(tokens, md.options, env);
  return { html, env };
}

test("bib reader parses authors and et al.", () => {
  const e = bib.get("lin2022a")!;
  const { list, etal } = people(e.fields.author);
  assert.equal(list[0].last, "Lin");
  assert.equal(etal, true);
});

test("labels with the same author text and year get a and b", () => {
  const l = citeLabels(bib, ["lin2022a", "lin2022b", "chu2005preference"]);
  assert.equal(l.get("lin2022a")!.year, "2022a");
  assert.equal(l.get("lin2022b")!.year, "2022b");
  assert.equal(l.get("chu2005preference")!.authors, "Chu and Ghahramani");
});

test("parenthetical, narrative, and year-only citations", () => {
  const { html, env } = render("A [@chu2005preference] and @chu2005preference and [-@chu2005preference].");
  assert.match(html, /\(<a class="cite-link" href="#ref-chu2005preference"[^>]*>Chu and Ghahramani, 2005<\/a>\)/);
  assert.match(html, />Chu and Ghahramani \(2005\)</);
  assert.match(html, />2005</);
  assert.deepEqual(env.errors, []);
});

test("a title with math is typeset, and its braces are dropped", () => {
  const html = workTitleHtml("Top-$k$ Ranking with {B}ayes & Co.");
  assert.match(html, /^Top-<span class="katex">/);
  assert.match(html, /<\/span> Ranking with Bayes &amp; Co\.$/);
  assert.doesNotMatch(html, /\$/);
});

test("an email address is not a citation", () => {
  const { html, env } = render("Write to hi@chu2005preference.org.");
  assert.doesNotMatch(html, /cite-link/);
  assert.deepEqual(env.errors, []);
});

test("unknown citation keys are errors", () => {
  const { env } = render("See [@nobody2020nothing].");
  assert.equal(env.errors.length, 1);
});

test("headings are numbered and labeled", () => {
  const labels = new Map<string, Label>();
  const { html } = render("# Title {#sec-title}\n\n## First {#sec-first}\n\n### Sub {#sec-sub}\n\n## Plain {.unnumbered}\n", labels);
  assert.match(html, /<h2 id="sec-first"><span class="sec-num">3\.1<\/span>/);
  assert.match(html, /<h3 id="sec-sub"><span class="sec-num">3\.1\.1<\/span>/);
  assert.equal(labels.get("sec-first")!.num, "3.1");
  assert.equal(labels.get("sec-title")!.level, 1);
});

test("equations are numbered and cross-referenced", () => {
  const { html, env } = render("$$\na = b\n$$ {#eq-test}\n\nSee @eq-test and [-@eq-test].");
  assert.match(html, /<div class="math-display" id="eq-test">/);
  assert.match(html, /\(3\.1\)/);
  assert.match(html, /Equation \(3\.1\)/);
  assert.deepEqual(env.errors, []);
});

test("inline math does not swallow prices", () => {
  const { html } = render("It costs $5 and $10.");
  assert.doesNotMatch(html, /katex/);
});

test("callouts are numbered and nest", () => {
  const { html } = render("::: {.exercise #exr-a}\nQ\n\n::: {.solution}\nA\n:::\n:::\n\n::: {.definition #def-a title=\"Thing $x$\"}\nD\n:::\n");
  assert.match(html, /Exercise 3\.1/);
  assert.match(html, /<details class="callout callout-solution"/);
  assert.match(html, /Definition 3\.1/);
  assert.match(html, /class="katex"/);
});

test("figure blocks render static SVG and are numbered", () => {
  const { html, env } = render("```{figure}\n//| figure: demo-wave\n//| label: fig-a\n//| fig-cap: \"Cap [@chu2005preference]\"\nfreq: 3\n```\n\nSee @fig-a.");
  assert.deepEqual(env.errors, []);
  assert.match(html, /<figure class="figure" id="fig-a">/);
  assert.match(html, /data-figure="demo-wave"/);
  assert.match(html, /Figure 3\.1/);
  assert.match(html, /cite-link/);
});

test("out-of-range figure parameters are errors", () => {
  const { env } = render("```{figure}\n//| figure: demo-wave\nfreq: 99\n```\n");
  assert.equal(env.errors.length, 1);
});

test("unresolved cross-references are errors", () => {
  const { env } = render("See @sec-nowhere.");
  assert.equal(env.errors.length, 1);
});

test("a brief renders its rows with compact section pointers", () => {
  const labels = new Map<string, Label>();
  const md = createMarkdown({ bib, figures, lang: "en" });
  const env = newEnv({ num: "3", kind: "chapter", href: "en/x/03.html", file: "test.md" }, labels);
  md.parse("# Title {#sec-title}\n\n## First {#sec-first}\n", env);
  const brief = parseBrief({ ideas: ["**Settled:** an idea (@sec-first)."], open: ["The chapter (@sec-title)."] }, md, env)!;
  const html = renderBrief(brief, md, env, UI.en);
  assert.deepEqual(env.errors, []);
  assert.match(html, /<dt>Ideas<\/dt><dd><ul><li><strong>Settled:<\/strong> an idea \(<a class="xref" href="@@ROOT@@en\/x\/03\.html#sec-first">§3\.1<\/a>\)\.<\/li>/);
  assert.match(html, />Ch\. 3<\/a>/);
  assert.doesNotMatch(html, /Evidence/);
});

test("a brief with a citation, no pointer, or an unknown row is an error", () => {
  const md = createMarkdown({ bib, figures, lang: "en" });
  const env = newEnv({ num: "3", kind: "chapter", href: "en/x/03.html", file: "test.md" }, new Map());
  parseBrief({ ideas: ["Cited [@chu2005preference] (@sec-first).", "Points nowhere."], later: ["x (@sec-first)."] }, md, env);
  assert.equal(env.errors.length, 3);
  assert.deepEqual(env.cites, []);
  const env2 = newEnv({ num: "3", kind: "chapter", href: "en/x/03.html", file: "test.md" }, new Map());
  assert.equal(parseBrief(["a list"], md, env2), undefined);
  assert.equal(env2.errors.length, 1);
});

test("el() merges fill, stroke, and a caller's style into one style attribute", async () => {
  const { el } = await import("../figures/lib/svg.ts");
  const out = el("rect", { x: 1, fill: "red", style: "cursor:pointer" });
  assert.equal(out.match(/style=/g)!.length, 1);
  assert.match(out, /style="fill:red;cursor:pointer"/);
});

function renderZh(src: string, labels = new Map<string, Label>()) {
  const md = createMarkdown({ bib, figures, lang: "zh" });
  const env = newEnv({ num: "3", kind: "chapter", href: "zh/x/03.html", file: "test.md" }, labels);
  const tokens = md.parse(src, env);
  env.citeLabels = citeLabels(bib, env.cites);
  return md.renderer.render(tokens, md.options, env);
}

test("Chinese: a line break between Chinese characters is dropped; next to Latin it is a space", () => {
  const html = renderZh("后验均值\n随观测增加。The kernel\nmatters，而且\nBoTorch 默认如此。");
  assert.match(html, /后验均值随观测增加。The kernel matters，而且 BoTorch 默认如此。/);
});

test("Chinese: citations use 等人 in running text, 等 in parentheses, 与 between two authors", () => {
  const html = renderZh("见 @lin2022a。另见 [@lin2022b; @chu2005preference]。@chu2005preference 提出。");
  assert.match(html, /Lin 等人（2022a）/);
  assert.match(html, /（<a[^>]*>Lin 等，2022b<\/a>；<a[^>]*>Chu 与 Ghahramani，2005<\/a>）/);
  assert.match(html, /Chu 与 Ghahramani（2005）/);
});

test("Chinese: spaces between Chinese and a reference are removed; next to Latin, math, and code they stay", () => {
  const html = '<p>在 <a class="xref" href="#">第 10 章</a> 中，见 <span class="cite">（<a>Lin 等，2022</a>）</span> 。使用 EUBO 选择 <span class="katex"><span>x</span></span> 时 <code>a b</code> 与 第 3 步</p>';
  assert.equal(tightenCjkSpaces(html), '<p>在<a class="xref" href="#">第 10 章</a>中，见<span class="cite">（<a>Lin 等，2022</a>）</span>。使用 EUBO 选择 <span class="katex"><span>x</span></span> 时 <code>a b</code> 与第 3 步</p>');
});

test("Chinese: no space next to full-width punctuation, even before Latin or digits", () => {
  assert.equal(tightenCjkSpaces("<p><strong>结论。</strong> 2020 年，见 “好” EUBO。</p>"), "<p><strong>结论。</strong>2020 年，见“好”EUBO。</p>");
});

test("Chinese: an English quotation mark keeps its space", () => {
  // The title of a cited work and the original of a quotation are English text on a Chinese page.
  assert.equal(tightenCjkSpaces("<p>见 <em>An Evaluation of “Report Cards” on Models</em>。</p>"), "<p>见 <em>An Evaluation of “Report Cards” on Models</em>。</p>");
  assert.equal(tightenCjkSpaces("<p>（one of the models’ top ideas, the <em>“literal”</em> one）</p>"), "<p>（one of the models’ top ideas, the <em>“literal”</em> one）</p>");
  assert.equal(tightenCjkSpaces("<p>《“蒙混过关”的科学》（The Science of “Muddling Through”）（<a>Lindblom，1959</a>）</p>"), "<p>《“蒙混过关”的科学》（The Science of “Muddling Through”）（<a>Lindblom，1959</a>）</p>");
  assert.equal(tightenCjkSpaces("<p>Kahneman (2022). <a>“Try to Design” a title</a> and ‘No Preference’ options</p>"), "<p>Kahneman (2022). <a>“Try to Design” a title</a> and ‘No Preference’ options</p>");
  // Full-width punctuation across the space still takes the space away.
  assert.equal(tightenCjkSpaces("<p>Clarke（1980） “situational” Crime Prevention 与 “A Life Worth Living” （<a>Mellor，2016</a>）</p>"), "<p>Clarke（1980）“situational” Crime Prevention 与“A Life Worth Living”（<a>Mellor，2016</a>）</p>");
  // A mark with Chinese inside it, or with a Chinese character outside either mark of its pair, is a Chinese one.
  assert.equal(tightenCjkSpaces("<p>使用 EUBO “上界” 与 GPT-4 “拒绝” 2 次，称为 “token” 的单位</p>"), "<p>使用 EUBO“上界”与 GPT-4“拒绝”2 次，称为“token”的单位</p>");
  assert.equal(tightenCjkSpaces("<p>使用 Claude “Opus” 模型，输出 “yes” 2 次</p>"), "<p>使用 Claude“Opus”模型，输出“yes”2 次</p>");
});

// ---- What a book's config changes ---------------------------------------------

test("a brief takes the rows the book names; a row may need no pointer", () => {
  const md = createMarkdown({ bib, figures, lang: "en" });
  const env = newEnv({ num: "3", kind: "chapter", href: "en/x/03.html", file: "test.md" }, new Map());
  md.parse("# Title {#sec-title}\n\n## First {#sec-first}\n", env);
  const rows = { rows: ["question", "ideas"], unpointed: ["question"] };
  const brief = parseBrief({ question: ["What is a wave?"], ideas: ["An idea (@sec-first)."] }, md, env, rows)!;
  assert.deepEqual(env.errors, []);
  assert.match(renderBrief(brief, md, env, UI.en), /<dt>Question<\/dt>.*<dt>Ideas<\/dt>/);
  // Without the option, the default rows hold and `question` is unknown.
  const env2 = newEnv({ num: "3", kind: "chapter", href: "en/x/03.html", file: "test.md" }, new Map());
  parseBrief({ question: ["What is a wave?"], ideas: ["An idea (@sec-first)."] }, md, env2);
  assert.equal(env2.errors.filter((e) => /unknown row "question"/.test(e)).length, 1);
  // A row not exempted still needs its pointer.
  const env3 = newEnv({ num: "3", kind: "chapter", href: "en/x/03.html", file: "test.md" }, new Map());
  parseBrief({ question: ["Q?"], ideas: ["Points nowhere."] }, md, env3, rows);
  assert.equal(env3.errors.length, 1);
});

test("a callout kind the book adds renders as a callout; unknown kinds stay plain blocks", () => {
  const src = "::: {.hint}\nTry the mean.\n:::\n\n::: {.evidence}\nTwo studies.\n:::\n";
  const plain = render(src).html;
  assert.match(plain, /<div class="block block-hint">/);
  assert.match(plain, /<div class="block block-evidence">/);
  const { html } = render(src, new Map(), { callouts: { hint: { label: "Hint", collapsed: true }, evidence: { label: "Evidence and assumptions" } } });
  assert.match(html, /<details class="callout callout-hint"><summary class="callout-head"><span class="callout-label">Hint<\/span>/);
  assert.match(html, /<div class="callout callout-evidence"><div class="callout-head"><span class="callout-label">Evidence and assumptions<\/span>/);
});

test("the title's number line is the book's choice", () => {
  const src = "# Title {#sec-title}\n";
  assert.match(render(src).html, /<h1 id="sec-title">Title<\/h1>/);
  assert.match(render(src, new Map(), { titleNumber: true }).html, /<h1 id="sec-title"><span class="chapter-num">Chapter 3<\/span>Title<\/h1>/);
});

test("a book adds KaTeX macros to the engine's", () => {
  const without = render("$\\EI(x)$");
  assert.equal(without.env.errors.length, 1);
  const withMacro = render("$\\EI(x) + \\R$", new Map(), { macros: { "\\EI": "\\operatorname{EI}" } });
  assert.deepEqual(withMacro.env.errors, []);
  assert.match(withMacro.html, /class="katex"/);
});

test("parts count from zero when the book says so, in both languages", () => {
  assert.equal(partName("en", "0"), "Part 0");
  assert.equal(partName("zh", "0"), "第零部分");
  assert.equal(partName("zh", "II"), "第二部分");
});

test("a book's words replace the engine's, and only those", () => {
  const before = { head: UI.zh.brief.head, ideas: UI.zh.brief.rows.ideas, search: UI.zh.search };
  try {
    extendUI({ zh: { brief: { head: "本章导读", rows: { question: "本章问题" } } } });
    assert.equal(UI.zh.brief.head, "本章导读");
    assert.equal(UI.zh.brief.rows.question, "本章问题");
    assert.equal(UI.zh.brief.rows.ideas, before.ideas);
    assert.equal(UI.zh.search, before.search);
    assert.equal(UI.zh.chapter("3"), "第 3 章");
  } finally {
    extendUI({ zh: { brief: { head: before.head, rows: { question: "问题" } } } });
  }
  assert.throws(() => extendUI({ de: {} } as never), /no edition language/);
});

test("a short Chinese table cell stays on one line", () => {
  const keep = (html: string) => keepShortCells(html, 8);
  assert.equal(keep("<td>相同</td>"), '<td style="white-space:nowrap">相同</td>');
  assert.equal(keep('<td style="text-align:right">第 7 块第 0 头</td>'), '<td style="text-align:right;white-space:nowrap">第 7 块第 0 头</td>');
  assert.equal(keep("<th><strong>seed0：重建部分</strong></th>"), '<th style="white-space:nowrap"><strong>seed0：重建部分</strong></th>');
  // Longer than the limit, without Chinese, or with a line break or a formula inside: as before.
  for (const cell of ["<td>在最后一个位置承载最多的头</td>", "<td>0.95</td>", "<td>A vs B</td>", "<td>相同<br>不同</td>", '<td>均值 <span class="katex">x</span></td>']) assert.equal(keep(cell), cell);
  // Every cell of a row is judged on its own, and a cell already kept is left alone.
  assert.equal(keep("<tr><td>7</td><td>仅共享向量</td><td>施动者单独承载一半差距所到的最后一个深度</td></tr>"), '<tr><td>7</td><td style="white-space:nowrap">仅共享向量</td><td>施动者单独承载一半差距所到的最后一个深度</td></tr>');
  assert.equal(keep(keep("<td>相同</td>")), '<td style="white-space:nowrap">相同</td>');
});


test("a mark stays with the inline formula it touches", () => {
  const f = (tex: string, pieces = 1, shown = "x") =>
    `<span class="katex"><span class="katex-mathml"><math><semantics><mrow></mrow><annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span>` +
    `<span class="katex-html" aria-hidden="true">${`<span class="katex-base"><span class="mord">${shown}</span></span>`.repeat(pieces)}</span></span>`;
  const keep = (html: string) => keepMathMarks(html, 24);
  const bound = (formula: string, mark: string, kind = "math-mark") => `<span class="${kind}">${formula}${mark}</span>`;
  // One piece, or several pieces that show little: the mark is bound, and only the mark.
  assert.equal(keep(`设 ${f("n")}，则`), `设 ${bound(f("n"), "，")}则`);
  assert.equal(keep(`当 ${f("\\gamma &lt; 1", 2)}。下一句`), `当 ${bound(f("\\gamma &lt; 1", 2), "。", "math-mark pieces")}下一句`);
  // A long formula of several pieces keeps its places to break; a long one of one piece cannot break anyway.
  const long = "\\text{long}", wide = "a".repeat(13);
  assert.equal(keep(`得 ${f(long, 2, wide)}，则`), `得 ${f(long, 2, wide)}，则`);
  assert.equal(keep(`得 ${f(long, 1, wide + wide)}，则`), `得 ${bound(f(long, 1, wide + wide), "，")}则`);
  // A Latin mark, a quotation mark (written as an entity), and an opening mark before the formula.
  assert.equal(keep(`let ${f("n")}, then`), `let ${bound(f("n"), ",")} then`);
  assert.equal(keep(`a ${f("\\sigma")}-algebra`), `a ${bound(f("\\sigma"), "-")}algebra`);
  assert.equal(keep(`any (${f("n")}) and &quot;${f("m")} is&quot;`), `any <span class="math-mark">(${f("n")})</span> and <span class="math-mark">&quot;${f("m")}</span> is&quot;`);
  assert.equal(keep(`（${f(long, 2, wide)}）`), `（${f(long, 2, wide)}）`);
  // No mark at the formula, a mark that belongs to the next words, or a displayed formula: as before.
  for (const html of [`设 ${f("n")} 增大`, `let ${f("n")} be`, `设 ${f("n")}（见下）`, `<span class="katex-display">${f("n")}</span>，则`]) assert.equal(keep(html), html);
  // Two formulas in a row are each judged, and a second pass changes nothing more.
  const two = `（${f("a")}、${f("b")}；`;
  assert.equal(keep(two), `<span class="math-mark">（${f("a")}、</span>${bound(f("b"), "；")}`);
  assert.equal(keep(keep(two)), keep(two));
});
