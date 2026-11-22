// The migration tool on a small book that carries its own copy of the
// engine: which files go, which imports change, and what is left alone.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { KIT, scratch } from "./helpers.ts";

const read = (f: string) => readFileSync(f, "utf8");

function miniBook(name: string): string {
  const book = scratch(name);
  const put = (file: string, body: string) => { mkdirSync(dirname(join(book, file)), { recursive: true }); writeFileSync(join(book, file), body); };
  put("package.json", JSON.stringify({
    name: "minibook", type: "module",
    scripts: { build: "node src/build.ts", dev: "node src/dev.ts", "refs:enrich": "node tools/refs/enrich.ts", films: "node tools/films.ts" },
    dependencies: { esbuild: "^0.28.2", katex: "^0.19.0", yaml: "^2.9.1" },
    devDependencies: { "@types/markdown-it": "^14.2.0", typescript: "^7.0.2" },
  }, null, 2));
  // The book's copy of the engine.
  for (const f of ["src/build.ts", "src/dev.ts", "src/client/main.ts", "src/pipeline/bib.ts", "src/pipeline/markdown.ts", "src/figures/types.ts", "src/figures/registry.ts", "src/figures/lib/svg.ts", "src/figures/lib/format.ts", "src/figures/lib/axis.ts", "src/figures/lib/random.ts", "src/figures/runtime/client.ts", "tools/shots.ts", "tools/site.ts", "tools/refs/enrich.ts"]) put(f, "// the book's copy\n");
  // The book's own code.
  put("src/figures/lib/own.ts", `import { el } from "./svg.ts";\nimport { ticks } from "./axis.ts";\nexport const own = () => el("g") + ticks;\n`);
  put("src/figures/wave.ts", `import { defineFigure, type State } from "./types.ts";
import type { Lang } from './types.ts';
import { el } from "./lib/svg.ts";
import { own } from "./lib/own.ts";
import data from "./data/wave.json" with { type: "json" };
export { tpl } from "./lib/format.ts";
import { parse } from "yaml";
const lazy = () => import("./lib/svg.ts");
export default defineFigure({ name: "wave" });
`);
  put("src/figures/data/wave.json", "{}\n");
  put("src/cover.ts", `import { rng } from "./figures/lib/random.ts";\nimport { lost } from "./lost.ts";\nexport const coverArt = () => String(rng) + lost;\n`);
  put("src/shims.d.ts", `declare module "virtual:figure-registry";\n`);
  put("test/wave.test.ts", `import { parseBib } from "../src/pipeline/bib.ts";\nimport wave from "../src/figures/wave.ts";\nimport { loadFigures } from "../src/figures/registry.ts";\n`);
  put("tools/films.ts", `import { spawnSync } from "node:child_process";\nimport { serve } from "./site.ts";\nspawnSync("node", ["src/build.ts", "--lenient", "--out", ".cache/films-site"]);\n`);
  put("Makefile", "build:\n\tnpm run build\ncheck: build\n\tnode tools/shots.ts --all\npreview:\n\tcd .cache/snapshot && node src/build.ts --lenient --out $(CURDIR)/_site\n");
  put("CONVENTIONS.md", "Macros live in `src/pipeline/markdown.ts`.\nRun `node tools/films.ts`.\n");
  return book;
}

function recipe(name: string): string {
  const dir = scratch(name);
  mkdirSync(join(dir, "files/src"), { recursive: true });
  writeFileSync(join(dir, "migrate.json"), JSON.stringify({
    keep: ["src/figures/lib/axis.ts"],
    remove: ["src/shims.d.ts"],
    edits: [{ file: "src/cover.ts", replace: [["String(rng)", "String(rng(1))"]] }],
  }));
  writeFileSync(join(dir, "files/book.config.ts"), `export default { bookkit: "v0.1.0" };\n`);
  writeFileSync(join(dir, "files/src/hooks.ts"), "export const hooks = {};\n");
  return dir;
}

const migrate = (book: string, ...args: string[]) => spawnSync(process.execPath, [join(KIT, "tools/migrate.ts"), "--bookkit", "../bookkit", ...args], { cwd: book, encoding: "utf8" });

test("a dry run reports and writes nothing", () => {
  const book = miniBook("migrate-dry");
  const before = read(join(book, "src/figures/wave.ts"));
  const r = migrate(book, "--recipe", recipe("migrate-dry-recipe"), "--dry");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /dry run: nothing was written/);
  assert.equal(read(join(book, "src/figures/wave.ts")), before);
  assert.ok(existsSync(join(book, "src/build.ts")));
  assert.ok(!existsSync(join(book, "book.config.ts")));
});

test("engine files go, imports of them point at bookkit, and the book's own stay", () => {
  const book = miniBook("migrate-run");
  const steps = recipe("migrate-run-recipe");
  const r = migrate(book, "--recipe", steps);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // The engine's files are gone; the one the recipe keeps, and the book's own, are not.
  for (const f of ["src/build.ts", "src/dev.ts", "src/client/main.ts", "src/pipeline/bib.ts", "src/figures/types.ts", "src/figures/lib/svg.ts", "src/figures/runtime/client.ts", "tools/shots.ts", "tools/site.ts", "tools/refs/enrich.ts", "src/shims.d.ts"]) assert.ok(!existsSync(join(book, f)), `${f} should be gone`);
  for (const f of ["src/figures/lib/axis.ts", "src/figures/lib/own.ts", "src/figures/wave.ts", "src/figures/data/wave.json", "tools/films.ts"]) assert.ok(existsSync(join(book, f)), `${f} should stay`);
  assert.ok(!existsSync(join(book, "src/pipeline")), "a directory left empty is removed");
  // Imports: static, type-only, single-quoted, re-exported, and dynamic ones change when they lead to an engine file.
  assert.equal(read(join(book, "src/figures/wave.ts")), `import { defineFigure, type State } from "bookkit/figures/types.ts";
import type { Lang } from 'bookkit/figures/types.ts';
import { el } from "bookkit/figures/lib/svg.ts";
import { own } from "./lib/own.ts";
import data from "./data/wave.json" with { type: "json" };
export { tpl } from "bookkit/figures/lib/format.ts";
import { parse } from "yaml";
const lazy = () => import("bookkit/figures/lib/svg.ts");
export default defineFigure({ name: "wave" });
`);
  // A kept engine file is the book's own: imports of it stay relative.
  assert.equal(read(join(book, "src/figures/lib/own.ts")), `import { el } from "bookkit/figures/lib/svg.ts";\nimport { ticks } from "./axis.ts";\nexport const own = () => el("g") + ticks;\n`);
  assert.match(read(join(book, "src/cover.ts")), /from "bookkit\/figures\/lib\/random\.ts"/);
  assert.equal(read(join(book, "test/wave.test.ts")), `import { parseBib } from "bookkit/pipeline/bib.ts";\nimport wave from "../src/figures/wave.ts";\nimport { loadFigures } from "bookkit/figures/registry.ts";\n`);
  // A tool of the book that starts a build starts bookkit's.
  assert.match(read(join(book, "tools/films.ts")), /from "bookkit\/tools\/site\.ts";\nspawnSync\("node", \["node_modules\/bookkit\/bin\/bookkit\.ts", "build", "--lenient"/);
  // The recipe: files added, an edit applied.
  assert.equal(read(join(book, "book.config.ts")), `export default { bookkit: "v0.1.0" };\n`);
  assert.ok(existsSync(join(book, "src/hooks.ts")));
  assert.match(read(join(book, "src/cover.ts")), /String\(rng\(1\)\)/);
  // package.json: the dependency, the scripts, and only the engine dependencies the book no longer imports are dropped.
  const pkg = JSON.parse(read(join(book, "package.json")));
  assert.deepEqual(pkg.dependencies, { bookkit: "file:../bookkit", yaml: "^2.9.1" });
  assert.deepEqual(pkg.devDependencies, { typescript: "^7.0.2" });
  assert.deepEqual(pkg.scripts, { build: "bookkit build", dev: "bookkit dev", "refs:enrich": "bookkit refs-enrich", films: "node tools/films.ts" });
  assert.equal(read(join(book, "Makefile")), "build:\n\tnpm run build\ncheck: build\n\tnode node_modules/bookkit/bin/bookkit.ts shots --all\npreview:\n\tcd .cache/snapshot && node node_modules/bookkit/bin/bookkit.ts build --lenient --out $(CURDIR)/_site\n");
  // What a person still has to look at is listed: an import that leads nowhere, the prose that names a moved file.
  assert.match(r.stdout, /1 import\(s\) lead nowhere; they need a decision:\n  src\/cover\.ts: \.\/lost\.ts/);
  assert.match(r.stdout, /CONVENTIONS\.md:1: Macros live in `src\/pipeline\/markdown\.ts`\./);
  // Run again: there is nothing left to migrate, and it says so.
  const again = migrate(book, "--recipe", steps);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /no engine files here/);
});

test("a recipe that no longer fits the book stops the migration", () => {
  const book = miniBook("migrate-stale");
  const dir = recipe("migrate-stale-recipe");
  writeFileSync(join(dir, "migrate.json"), JSON.stringify({ edits: [{ file: "src/cover.ts", replace: [["not in the file", "x"]] }] }));
  const r = migrate(book, "--recipe", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the recipe's edit of src\/cover\.ts no longer applies/);
  // Nothing was written: the engine is still there, and no import was touched.
  assert.ok(existsSync(join(book, "src/build.ts")));
  assert.match(read(join(book, "src/figures/wave.ts")), /from "\.\/types\.ts"/);
  assert.equal(JSON.parse(read(join(book, "package.json"))).scripts.build, "node src/build.ts");
});
