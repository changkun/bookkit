// What the tests that run a whole build share: a scratch directory inside the
// checkout (.cache/test/, ignored by git), a copy of a fixture book in it, and
// the command line run as a book would run it.

import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

export const KIT = dirname(import.meta.dirname);
export const FIXTURES = join(import.meta.dirname, "fixtures");

// A clean directory for one test.
export function scratch(name: string): string {
  const dir = join(KIT, ".cache", "test", name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

// A copy of a book to change and build. The copy is inside the checkout, so
// its imports of "bookkit/..." resolve as the fixture's do.
export function copyBook(from: string, name: string): string {
  const dir = scratch(name);
  cpSync(from, dir, { recursive: true, filter: (f) => !/(^|\/)(_site|\.cache)$/.test(f) });
  return dir;
}

export interface Built { status: number; out: string; log: string; read(file: string): string }

// `bookkit build` in a book's root, with the checkout taken as it is (the
// tests are not a book pinned to a version).
export function build(book: string, ...args: string[]): Built {
  const out = join(book, "_site");
  const r = spawnSync(process.execPath, [join(KIT, "bin/bookkit.ts"), "build", ...(args.includes("--pinned") ? [] : ["--any-bookkit"]), ...args.filter((a) => a !== "--pinned")], { cwd: book, encoding: "utf8", env: { ...process.env, BOOKKIT_ANY: "" } });
  return { status: r.status ?? -1, out, log: `${r.stdout}${r.stderr}`, read: (file) => readFileSync(join(out, file), "utf8") };
}
