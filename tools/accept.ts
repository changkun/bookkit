// The test of a migration: a book at its committed HEAD is built twice, by the
// engine it carries and by bookkit after tools/migrate.ts, and the two sites
// must be the same file for file. The book's repository is only read.
//
//   node tools/accept.ts <book> [--tests] [--no-engine-at] [--env NAME=value ...]
//                        [--books <dir>] [--work <dir>]
//
// <book> is the name of a checkout beside bookkit (or under --books) that has a
// recipe in migrations/<book>/ and its node_modules installed. Work goes under
// .cache/accept/ (or --work):
//
//   base/<book>          git archive HEAD, node_modules linked to the checkout's
//   sites/<book>.base    its site, built by its own src/build.ts
//   mig/<book>           git archive HEAD, migrated, with its own node_modules
//   sites/<book>.cand    its site, built by bookkit
//
// Both builds run with the clock pinned, because a build stamps every page with
// a hash of the time. --env passes a variable to both builds (scalable-oversight
// needs FILMS=<its checkout>/.cache/films, as its Makefile's deploy does).
// --no-engine-at takes the `engineAt` key out of the migrated config, to see
// what dropping it would change. --tests also runs the migrated copy's tests
// and type check. The exit code is 0 when no file differs, 3 otherwise.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const KIT = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const value = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const book = args[0];
const BOOKS = resolve(value("books") ?? dirname(KIT));
const W = resolve(value("work") ?? join(KIT, ".cache/accept"));
if (!book || book.startsWith("--") || !existsSync(join(KIT, "migrations", book)) || !existsSync(join(BOOKS, book, ".git"))) {
  console.error("usage: node tools/accept.ts <book> [--tests] [--no-engine-at] [--env NAME=value ...] [--books <dir>] [--work <dir>]\n<book> needs a recipe in migrations/ and a checkout beside bookkit");
  process.exit(2);
}
if (!existsSync(join(BOOKS, book, "node_modules"))) { console.error(`${join(BOOKS, book)} has no node_modules: run npm ci there`); process.exit(2); }

const env: NodeJS.ProcessEnv = { ...process.env };
args.forEach((a, i) => { if (a === "--env") { const [k, ...v] = args[i + 1].split("="); env[k] = v.join("="); } });
const CLOCK = ["--import", "data:text/javascript,Date.now=()=>1795348800000"];
const run = (cmd: string, argv: string[], cwd: string, quiet = false) => spawnSync(cmd, argv, { cwd, env, stdio: quiet ? "pipe" : "inherit", encoding: "utf8" });
const archive = (into: string, keep: string[] = []) => {
  mkdirSync(into, { recursive: true });
  for (const f of readdirSync(into)) if (!keep.includes(f)) rmSync(join(into, f), { recursive: true, force: true });
  execFileSync("tar", ["-x", "-C", into], { input: execFileSync("git", ["-C", join(BOOKS, book), "archive", "HEAD"], { maxBuffer: 1 << 30 }) });
};

console.log(`== baseline: ${book} at HEAD, built by its own src/build.ts`);
const base = join(W, "base", book), baseSite = join(W, "sites", `${book}.base`), candSite = join(W, "sites", `${book}.cand`);
archive(base);
symlinkSync(join(BOOKS, book, "node_modules"), join(base, "node_modules"));
for (const site of [baseSite, candSite]) rmSync(site, { recursive: true, force: true });
if (run(process.execPath, [...CLOCK, "src/build.ts", "--out", baseSite], base).status !== 0) process.exit(1);

console.log(`== migrate a fresh copy`);
const mig = join(W, "mig", book);
archive(mig, ["node_modules"]);
if (!existsSync(join(W, "mig", "bookkit"))) symlinkSync(KIT, join(W, "mig", "bookkit"));  // so that "file:../bookkit" resolves
if (run(process.execPath, [join(KIT, "tools/migrate.ts"), "--bookkit", "../bookkit"], mig).status !== 0) process.exit(1);
if (args.includes("--no-engine-at")) {
  const cfg = join(mig, "book.config.ts"), before = readFileSync(cfg, "utf8"), after = before.replace(/\n  engineAt: "src",\n/, "\n");
  if (after === before) { console.error("the migrated config has no engineAt key to take out"); process.exit(1); }
  writeFileSync(cfg, after);
}
if (run("npm", ["install", "--no-audit", "--no-fund", "--silent"], mig).status !== 0) process.exit(1);
if (!lstatSync(join(mig, "node_modules/bookkit")).isSymbolicLink()) { console.error("node_modules/bookkit is not a link to the checkout"); process.exit(1); }

console.log(`== candidate: built by bookkit`);
if (run(process.execPath, [...CLOCK, "node_modules/bookkit/bin/bookkit.ts", "build", "--any-bookkit", "--out", candSite], mig).status !== 0) process.exit(1);

const count = (dir: string): number => readdirSync(dir, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? count(join(dir, f.name)) : 1), 0);
const differing = (spawnSync("diff", ["-rq", baseSite, candSite], { encoding: "utf8" }).stdout ?? "").trim().split("\n").filter(Boolean);
console.log(`== ${count(baseSite)} files in the baseline, ${count(candSite)} in the candidate, ${differing.length} difference(s)`);
for (const line of differing.slice(0, 40)) console.log("   " + line.replaceAll(join(W, "sites") + "/", ""));
if (differing.length > 40) console.log(`   ... and ${differing.length - 40} more`);

if (args.includes("--tests")) {
  const t = run("npm", ["test", "--silent"], mig, true);
  console.log("== tests of the migrated copy\n" + ((t.stdout ?? "") + (t.stderr ?? "")).split("\n").filter((l) => /^. (tests|pass|fail) \d|^✖|^not ok/.test(l)).join("\n"));
  const c = run("npx", ["tsc", "--noEmit"], mig, true);
  console.log(c.status === 0 ? "== type check of the migrated copy passes" : ((c.stdout ?? "") + (c.stderr ?? "")).split("\n").slice(0, 30).join("\n"));
}
process.exit(differing.length ? 3 : 0);
