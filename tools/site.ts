// Shared by the browser checks (shots.ts, large.ts): the Chromium to drive and
// a static server for the built site.

import { createServer } from "node:http";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { homedir } from "node:os";

// The Chromium that Playwright has cached (macOS, then Linux), unless CHROME
// names another. Undefined lets Playwright look for its own.
export function chromePath(): string | undefined {
  if (process.env.CHROME) return process.env.CHROME;
  for (const base of [join(homedir(), "Library/Caches/ms-playwright"), join(homedir(), ".cache/ms-playwright")]) {
    if (!existsSync(base)) continue;
    const dirs = readdirSync(base).filter((d) => d.startsWith("chromium-")).sort().reverse();
    for (const d of dirs) {
      for (const p of ["chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "chrome-mac/Chromium.app/Contents/MacOS/Chromium", "chrome-linux/chrome"]) {
        if (existsSync(join(base, d, p))) return join(base, d, p);
      }
    }
  }
  return undefined;
}

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4" };

// `base` serves the site under a sub-path ("/minterp/"), as a host that publishes
// it in a sub-directory does; anything outside it is not found, so a link that
// only works from the root shows up as an error.
export function serve(SITE: string, base = "/"): Promise<{ url: string; close(): void }> {
  const under = `/${base.split("/").filter(Boolean).join("/")}/`.replace("//", "/");
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      let p = decodeURIComponent((req.url ?? "/").split("?")[0]);
      if (!p.startsWith(under)) { res.writeHead(404); res.end("not found"); return; }
      p = p.slice(under.length - 1);
      if (p.endsWith("/")) p += "index.html";
      const f = join(SITE, p);
      if (!existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream" });
      res.end(readFileSync(f));
    });
    srv.listen(0, () => {
      const a = srv.address();
      resolve({ url: `http://localhost:${typeof a === "object" && a ? a.port : 0}${under}`, close: () => srv.close() });
    });
  });
}
