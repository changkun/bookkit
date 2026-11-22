// Move a book that carries its own copy of the engine onto bookkit. Run from
// the book's root, on a clean working tree, and review the result as a diff:
//
//   node ../bookkit/tools/migrate.ts [--recipe <dir>] [--bookkit <path>] [--dry]
//
// What it does, in this order:
//
//   1. Finds the engine files in the book: every file that sits where the
//      book's copy of a bookkit file used to (src/pipeline/markdown.ts for
//      pipeline/markdown.ts, src/figures/lib/svg.ts for figures/lib/svg.ts,
//      tools/shots.ts for tools/shots.ts, ...). The list comes from bookkit's
//      own tree, so it follows the engine as it grows.
//   2. Rewrites the imports of every other source file of the book (figures,
//      films, the cover, tests, tools): a relative import that leads to an
//      engine file becomes "bookkit/<that file>". Imports between the book's
//      own files, and imports of packages, are left as they are. A tool of
//      the book that starts a build (spawnSync("node", ["src/build.ts", ...]))
//      starts bookkit's instead.
//   3. Deletes the engine files.
//   4. Applies the book's recipe: the files only this book needs (its
//      book.config.ts, the hooks that carry what its build.ts did for it
//      alone), a few text edits, and the engine files it keeps for now.
//   5. Edits package.json (the bookkit dependency, the build and dev scripts,
//      the engine's dependencies the book no longer imports) and replaces the
//      engine's commands in the Makefile and the CI workflows.
//
// Everything is worked out first and written at the end, so a recipe that no
// longer fits the book stops the migration with the book untouched. It never
// commits, installs, or builds. Afterwards: npm install, a build, the tests.
// --dry prints what would change and writes nothing.
//
// A recipe is a directory: migrate.json and, beside it, files/ (copied over
// the book). bookkit/migrations/<package name>/ is used when --recipe is not
// given. migrate.json:
//
//   { "keep":   ["src/figures/lib/axis.ts"],     engine files the book keeps as its own
//     "remove": ["src/shims.d.ts"],             more files to delete
//     "edits":  [{ "file": "test/films.test.ts", "replace": [["old text", "new text"]] }] }
//
// An edit's old text is matched after step 2, so it names imports as rewritten.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const KIT = dirname(dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const dry = argv.includes("--dry");
const recipeArg = argv.includes("--recipe") ? argv[argv.indexOf("--recipe") + 1] : undefined;
// Where package.json will say bookkit is: by default, this checkout as seen from the book.
const kitArg = argv.includes("--bookkit") ? argv[argv.indexOf("--bookkit") + 1] : undefined;
const posix = (p: string) => p.split(sep).join("/");

interface Recipe { keep?: string[]; remove?: string[]; edits?: Array<{ file: string; replace: Array<[string, string]> }> }

// Where a book keeps its copy of each part of the engine.
const PLACES: Array<{ kit: string; book: string; files?: RegExp }> = [
  { kit: "build.ts", book: "src/build.ts" },
  { kit: "dev.ts", book: "src/dev.ts" },
  { kit: "client", book: "src/client", files: /^main\.ts$/ },
  { kit: "pipeline", book: "src/pipeline", files: /\.ts$/ },
  { kit: "figures", book: "src/figures", files: /^(types|static|registry)\.ts$/ },
  { kit: "figures/lib", book: "src/figures/lib", files: /\.ts$/ },
  { kit: "figures/runtime", book: "src/figures/runtime", files: /\.ts$/ },
  { kit: "tools", book: "tools", files: /^(shots|large|site|og-image)\.ts$|^contrast\.py$/ },
  { kit: "tools/refs", book: "tools/refs", files: /\.ts$/ },
];
// The engine's commands, as a Makefile, a workflow, or a package script writes them.
const RUN = "node node_modules/bookkit/bin/bookkit.ts";
const COMMANDS: Array<[RegExp, string]> = [
  [/\bnode src\/build\.ts\b/g, `${RUN} build`],
  [/\bnode src\/dev\.ts\b/g, `${RUN} dev`],
  [/\bnode tools\/shots\.ts\b/g, `${RUN} shots`],
  [/\bnode tools\/large\.ts\b/g, `${RUN} large`],
  [/\bnode tools\/og-image\.ts\b/g, `${RUN} og-image`],
  [/\bpython3 tools\/contrast\.py\b/g, `${RUN} contrast`],
  [/\bnode tools\/refs\/(enrich|resolve|lookup)\.ts\b/g, `${RUN} refs-$1`],
];
// What the engine installs for itself; a book needs one only if its own code imports it.
const ENGINE_DEPS = ["esbuild", "highlight.js", "katex", "markdown-it", "markdown-it-attrs", "yaml", "@types/markdown-it"];

function fail(msg: string): never { console.error(`migrate: ${msg}`); process.exit(1); }

if (!existsSync("package.json")) fail("run this from the book's root (no package.json here)");
if (resolve(".") === KIT) fail("this is bookkit itself; run it from a book's root");
const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { name?: string; scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
const recipeDir = recipeArg ? resolve(recipeArg) : join(KIT, "migrations", pkg.name ?? "");
if (recipeArg && !existsSync(join(recipeDir, "migrate.json"))) fail(`${recipeArg} has no migrate.json`);
const recipe: Recipe = existsSync(join(recipeDir, "migrate.json")) ? JSON.parse(readFileSync(join(recipeDir, "migrate.json"), "utf8")) : {};
const keep = new Set(recipe.keep ?? []);

// The plan: what each file will hold, and which files go. Nothing is written until the end.
const next = new Map<string, string>();
const text = (file: string) => next.get(file) ?? readFileSync(file, "utf8");
const notes: string[] = [];
const say = (s: string) => notes.push(s);

// 1. The engine files in the book: book path -> bookkit path.
const engine = new Map<string, string>();
for (const place of PLACES) {
  if (!place.files) { if (existsSync(place.book)) engine.set(place.book, place.kit); continue; }
  for (const f of readdirSync(join(KIT, place.kit))) {
    if (!place.files.test(f) || !statSync(join(KIT, place.kit, f)).isFile()) continue;
    const at = `${place.book}/${f}`;
    if (existsSync(at)) engine.set(at, `${place.kit}/${f}`);
  }
}
for (const k of keep) { if (!engine.has(k)) fail(`the recipe keeps ${k}, which is not an engine file in this book`); engine.delete(k); }
if (!engine.size) fail("no engine files here; the book is migrated already, or keeps them somewhere this tool does not know");
const removed = new Set([...engine.keys(), ...(recipe.remove ?? []).filter((f) => existsSync(f))]);

// 2. Imports that lead to an engine file, and builds started from a tool.
const SKIP = new Set(["node_modules", ".git", ".cache", "_site"]);
function sources(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    if (SKIP.has(f) || f.startsWith(".")) continue;
    const p = dir === "." ? f : `${dir}/${f}`;
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.(ts|mts|mjs|js)$/.test(f)) out.push(p);
  }
  return out;
}
const SPEC = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.{1,2}\/[^"']+)\2/g;
const PACKAGE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^."'][^"']*)["']/g;
const book = sources(".").filter((f) => !removed.has(f));
let rewrites = 0;
const rewritten: string[] = [], spawns: string[] = [];
for (const file of book) {
  const src = readFileSync(file, "utf8");
  let n = 0;
  let out = src.replace(SPEC, (all, lead: string, q: string, spec: string) => {
    const kit = engine.get(posix(relative(".", resolve(dirname(file), spec))));
    if (!kit) return all;
    n++;
    return `${lead}${q}bookkit/${kit}${q}`;
  });
  if (n) { rewrites += n; rewritten.push(file); }
  if (engine.has("src/build.ts") && out.includes('["src/build.ts",')) { out = out.replaceAll('["src/build.ts",', '["node_modules/bookkit/bin/bookkit.ts", "build",'); spawns.push(file); }
  if (out !== src) next.set(file, out);
}
say(`imports: ${rewrites} rewritten to bookkit/... in ${rewritten.length} files`);
if (spawns.length) say(`builds started from a tool now start bookkit's: ${spawns.join(", ")}`);

// 3. The engine files go (and what the recipe names).
say(`removed: ${engine.size} engine files${removed.size > engine.size ? ` and ${removed.size - engine.size} more the recipe names` : ""}\n${[...removed].sort().map((f) => `  - ${f}`).join("\n")}`);
if (keep.size) say(`kept as the book's own: ${[...keep].join(", ")}`);

// 4. The recipe's files, then its edits.
const filesDir = join(recipeDir, "files");
const added: string[] = [];
if (existsSync(filesDir)) {
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else added.push(posix(relative(filesDir, p))); } };
  walk(filesDir);
  for (const f of added) { next.set(f, readFileSync(join(filesDir, f), "utf8")); removed.delete(f); }
  say(`added from the recipe: ${added.join(", ")}`);
} else say(`no recipe for "${pkg.name}" in ${recipeDir}: write book.config.ts by hand (README.md, Config)`);
for (const e of recipe.edits ?? []) {
  if (removed.has(e.file) || (!next.has(e.file) && !existsSync(e.file))) fail(`the recipe edits ${e.file}, which is not in this book`);
  let s = text(e.file);
  for (const [from, to] of e.replace) {
    if (!s.includes(from)) fail(`the recipe's edit of ${e.file} no longer applies: "${from.slice(0, 70)}" is not in the file (nothing was changed)`);
    s = s.replaceAll(from, to);
  }
  next.set(e.file, s);
  say(`edited by the recipe: ${e.file} (${e.replace.length} replacement${e.replace.length === 1 ? "" : "s"})`);
}

// 5. package.json, the Makefile, CI.
const after = [...new Set([...book, ...added.filter((f) => /\.(ts|mts|mjs|js)$/.test(f))])].filter((f) => !removed.has(f));
const imported = new Set<string>(); // packages the book's own code imports
for (const file of after) for (const m of text(file).matchAll(PACKAGE)) {
  if (!m[1].startsWith("node:") && !m[1].startsWith("virtual:")) imported.add(m[1].startsWith("@") ? m[1].split("/").slice(0, 2).join("/") : m[1].split("/")[0]);
}
const kitRel = kitArg ?? posix(relative(".", KIT));
pkg.dependencies = { ...(pkg.dependencies ?? {}), bookkit: `file:${kitRel}` };
const dropped: string[] = [];
for (const d of ENGINE_DEPS) {
  if (imported.has(d)) continue;
  for (const group of [pkg.dependencies, pkg.devDependencies]) if (group && d in group) { delete group[d]; dropped.push(d); }
}
pkg.dependencies = Object.fromEntries(Object.entries(pkg.dependencies).sort(([a], [b]) => a.localeCompare(b)));
// npm puts node_modules/.bin on the path, so a script names the command itself.
for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) pkg.scripts![name] = COMMANDS.reduce((s, [re, to]) => s.replace(re, to.replace(RUN, "bookkit")), cmd);
next.set("package.json", JSON.stringify(pkg, null, 2) + "\n");
say(`package.json: bookkit added as file:${kitRel}; scripts call bookkit${dropped.length ? `; dropped ${dropped.join(", ")} (the engine installs them)` : ""}`);

const commandFiles = ["Makefile", ...(existsSync(".github/workflows") ? readdirSync(".github/workflows").map((f) => `.github/workflows/${f}`) : [])].filter((f) => existsSync(f));
for (const f of commandFiles) {
  const s = text(f);
  const out = COMMANDS.reduce((x, [re, to]) => x.replace(re, to), s);
  if (out === s) continue;
  next.set(f, out);
  say(`${f}: the engine's commands now run bookkit`);
}

// What is left for a person: an import nothing resolves, and prose that names a file that is gone.
const there = (p: string) => (next.has(p) || existsSync(p)) && !removed.has(p);
const dangling: string[] = [];
for (const file of after) for (const m of text(file).matchAll(SPEC)) {
  const target = posix(relative(".", resolve(dirname(file), m[3])));
  if (!there(target)) dangling.push(`${file}: ${m[3]}`);
}
const mentions = new RegExp([...engine.keys()].map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"));
const prose: string[] = [];
for (const f of [...readdirSync(".").filter((f) => /\.md$/.test(f)), ...commandFiles]) {
  text(f).split("\n").forEach((line, i) => { if (mentions.test(line)) prose.push(`${f}:${i + 1}: ${line.trim().slice(0, 110)}`); });
}

// Write.
if (!dry) {
  for (const f of removed) rmSync(f);
  for (const d of new Set([...removed].map((f) => dirname(f)))) if (existsSync(d) && !readdirSync(d).length) rmSync(d, { recursive: true });
  for (const [f, body] of next) {
    mkdirSync(dirname(f), { recursive: true });
    // A recipe's file is copied, not rewritten from text, so one that is not text arrives intact.
    if (added.includes(f) && body === readFileSync(join(filesDir, f), "utf8")) cpSync(join(filesDir, f), f);
    else writeFileSync(f, body);
  }
}
for (const n of notes) console.log(n);
if (dangling.length) { console.log(`\n${dangling.length} import(s) lead nowhere; they need a decision:`); for (const d of dangling) console.log(`  ${d}`); }
if (prose.length) { console.log(`\n${prose.length} line(s) of documentation or commands still name a file that moved to bookkit:`); for (const p of prose) console.log(`  ${p}`); }
console.log(`\n${dry ? "dry run: nothing was written" : "done"}. Next: npm install, then bookkit build, npm test, npx tsc --noEmit.`);
