#!/usr/bin/env node
// The command line. Run it from the book's root:
//
//   bookkit build [--out dir] [--lenient] [--only lang] [--gallery] [--dev] [--any-bookkit]
//   bookkit dev [--any-bookkit]         rebuild on change and serve at http://localhost:4400
//   bookkit shots [...]                 load pages in a browser and report problems (tools/shots.ts)
//   bookkit large [...]                 check the large view of figures on a phone (tools/large.ts)
//   bookkit sweep [...]                 check that nothing overlaps or overflows at any width (tools/sweep.ts)
//   bookkit bounce [...]                check the fixed header under an overscroll gesture (tools/bounce.ts)
//   bookkit og-image [lang]             render the link-preview image (tools/og-image.ts)
//   bookkit contrast [stylesheet]       check the stylesheet's color contrast (tools/contrast.py)
//   bookkit refs-enrich | refs-resolve | refs-lookup    bibliography tools (tools/refs/)
//   bookkit migrate [...]               move a book that carries its own engine onto bookkit
//
// Without the bin link (a Makefile, a snapshot directory):
//
//   node node_modules/bookkit/bin/bookkit.ts build

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const KIT = dirname(dirname(fileURLToPath(import.meta.url)));
const TOOLS: Record<string, string> = {
  shots: "tools/shots.ts", large: "tools/large.ts", sweep: "tools/sweep.ts", bounce: "tools/bounce.ts", "og-image": "tools/og-image.ts",
  "refs-enrich": "tools/refs/enrich.ts", "refs-resolve": "tools/refs/resolve.ts", "refs-lookup": "tools/refs/lookup.ts",
  migrate: "tools/migrate.ts", contrast: "tools/contrast.py",
};

const [cmd, ...rest] = process.argv.slice(2);

async function main() {
  if (cmd === "build") {
    const { build } = await import("../build.ts");
    await build(rest);
  } else if (cmd === "dev") {
    const { dev } = await import("../dev.ts");
    await dev(rest);
  } else if (cmd && TOOLS[cmd]) {
    // A tool is a program of its own: it runs as one, with the arguments given here.
    const tool = join(KIT, TOOLS[cmd]);
    const r = spawnSync(tool.endsWith(".py") ? "python3" : process.execPath, [tool, ...rest], { stdio: "inherit" });
    process.exit(r.status ?? 1);
  } else {
    console.error(`usage: bookkit <build|dev|${Object.keys(TOOLS).join("|")}> [options]\n(see ${join(KIT, "README.md")})`);
    process.exit(cmd ? 2 : 0);
  }
}

// An error the book's author can act on is one line; BOOKKIT_TRACE=1 shows where it came from.
main().catch((e) => { console.error(e instanceof Error && !process.env.BOOKKIT_TRACE ? `bookkit: ${e.message}` : e); process.exit(1); });
