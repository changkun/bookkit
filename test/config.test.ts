// The version pin, checked against a throwaway checkout, and the parts of
// the config that are plain functions: the theme's CSS.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { kitState, pinProblem } from "../config.ts";
import { themeCss } from "../pipeline/theme.ts";
import { FIXTURES, build, copyBook, scratch } from "./helpers.ts";

function git(dir: string, ...args: string[]): string {
  const r = spawnSync("git", ["-C", dir, "-c", "user.name=test", "-c", "user.email=test@example.org", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

test("the pin names the checkout's commit, by tag or by hash, and nothing else passes", () => {
  const kit = scratch("pin-checkout");
  writeFileSync(join(kit, "package.json"), JSON.stringify({ name: "bookkit", version: "0.1.0" }));
  // No history: only the package version can be checked.
  // (The scratch folder is inside this checkout, so git would find the outer repository; the
  // check must not take that for the checkout's own history.)
  assert.equal(kitState(kit).git, false);
  assert.equal(pinProblem("v0.1.0", kit), undefined);
  assert.match(pinProblem("v0.2.0", kit)!, /pinned to bookkit v0\.2\.0, and .* is version 0\.1\.0 with no git history/);

  git(kit, "init", "-q", "-b", "main");
  // A repository with no commit yet.
  assert.match(pinProblem("v0.1.0", kit)!, /has no commit yet; pass --any-bookkit/);
  assert.match(pinProblem(undefined, kit)!, /names no bookkit version; add bookkit: "<tag or commit>"/);

  git(kit, "add", "-A");
  git(kit, "commit", "-q", "-m", "first");
  const first = git(kit, "rev-parse", "HEAD");
  git(kit, "tag", "v0.1.0");
  assert.equal(pinProblem("v0.1.0", kit), undefined);
  assert.equal(pinProblem(first, kit), undefined);
  assert.equal(pinProblem(first.slice(0, 10), kit), undefined);
  assert.match(pinProblem("v9.9.9", kit)!, /pinned to bookkit v9\.9\.9, which is not a tag or commit of the checkout/);
  // A branch always names the checkout's own commit; it is not a version to pin.
  assert.match(pinProblem("main", kit)!, /pinned to bookkit main, which is not a tag or commit/);
  assert.match(pinProblem("HEAD", kit)!, /which is not a tag or commit/);

  // An uncommitted change: the checkout is no longer what the tag names.
  writeFileSync(join(kit, "build.ts"), "// work in progress\n");
  assert.match(pinProblem("v0.1.0", kit)!, /is at that commit with uncommitted changes/);

  // A later commit: the old pin names another state.
  git(kit, "add", "-A");
  git(kit, "commit", "-q", "-m", "second");
  const second = git(kit, "rev-parse", "HEAD");
  const moved = pinProblem("v0.1.0", kit)!;
  assert.match(moved, new RegExp(`pinned to bookkit v0\\.1\\.0 \\(${first.slice(0, 12)}\\), and the checkout at .* is at ${second.slice(0, 12)}`));
  assert.match(moved, /check out v0\.1\.0 there, change the pin in book\.config\.ts, or pass --any-bookkit/);
  assert.equal(pinProblem(second, kit), undefined);
  // Going back to the tag satisfies it again.
  git(kit, "checkout", "-q", "v0.1.0");
  assert.equal(pinProblem("v0.1.0", kit), undefined);
});

test("a build is held to the pin unless told to take the checkout as it is", () => {
  const book = copyBook(join(FIXTURES, "classic"), "pin-build");
  // This checkout is not at a commit tagged "v0.0.0-not-a-version", whatever state it is in.
  writeFileSync(join(book, "book.config.ts"), `export default { bookkit: "v0.0.0-not-a-version" };\n`);
  const held = build(book, "--pinned");
  assert.equal(held.status, 1);
  assert.match(held.log, /^bookkit: this book is pinned to bookkit v0\.0\.0-not-a-version/m);
  assert.match(held.log, /--any-bookkit \(or set BOOKKIT_ANY=1\)/);
  assert.equal(build(book).status, 0);
  // A book that names no version is refused too.
  writeFileSync(join(book, "book.config.ts"), `export default {};\n`);
  assert.match(build(book, "--pinned").log, /book\.config\.ts names no bookkit version/);
});

test("theme tokens become custom properties after the stylesheet's own", () => {
  assert.equal(themeCss(undefined), "");
  assert.equal(themeCss({}), "");
  const css = themeCss({ accent: "#0f6b5c", "font-ui": "Georgia, serif", dark: { accent: "#7fd1c1" } });
  assert.match(css, /:root \{\n  --accent: #0f6b5c;\n  --font-ui: Georgia, serif;\n\}/);
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\n  :root:not\(\[data-theme="light"\]\) \{\n    --accent: #7fd1c1;\n  \}\n\}/);
  assert.match(css, /:root\[data-theme="dark"\] \{\n  --accent: #7fd1c1;\n\}/);
  assert.throws(() => themeCss({ "--accent": "#000" }), /not a token name/);
  assert.throws(() => themeCss({ accent: "red; } body { display: none" }), /must be one CSS value/);
});
