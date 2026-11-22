// The figure registry. Every module in the book's figure directory
// (src/figures/*.ts unless the config says otherwise) is a figure whose name
// is its file name. There is no hand-maintained list: the build imports every
// module for static rendering, and the client bundle gets a generated map of
// lazy imports, so a figure is downloaded only on pages that embed it.

import { existsSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join, relative, resolve } from "node:path";
import type { AnyFigure } from "./types.ts";

// The directory a book keeps its figures in, relative to the book's root.
export const FIGURES_DIR = "src/figures";

// Files a book that still carries its own copy of the figure runtime keeps
// beside its figures; they are not figures.
const INFRA = new Set(["types.ts", "static.ts", "registry.ts"]);

export function figureFiles(dir: string = FIGURES_DIR): Array<{ name: string; path: string }> {
  const here = resolve(dir);
  if (!existsSync(here)) return [];
  return readdirSync(here)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts") && !INFRA.has(f))
    .sort()
    .map((f) => ({ name: f.replace(/\.ts$/, ""), path: join(here, f) }));
}

// A module that fails to load is reported and skipped, so one broken figure
// does not stop everyone else's build; pages that embed it then fail with
// "unknown figure module", and a strict build fails on the load error itself.
export async function loadFigures(errors: string[] = [], dir: string = FIGURES_DIR): Promise<Map<string, AnyFigure>> {
  const out = new Map<string, AnyFigure>();
  for (const { name, path } of figureFiles(dir)) {
    try {
      const mod = await import(pathToFileURL(path).href);
      const fig = mod.default as AnyFigure | undefined;
      if (!fig || typeof fig.render !== "function") throw new Error("no default figure export");
      if (fig.name !== name) throw new Error(`declares name "${fig.name}"; the name must equal the file name`);
      out.set(name, fig);
    } catch (e) {
      errors.push(`${relative(".", path)}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  return out;
}

// Source of the client's virtual:figure-registry module.
export function registrySource(only?: Set<string>, dir: string = FIGURES_DIR): string {
  const lines = figureFiles(dir).filter(({ name }) => !only || only.has(name)).map(({ name, path }) => `  ${JSON.stringify(name)}: () => import(${JSON.stringify(path)}),`);
  return `export const REGISTRY = {\n${lines.join("\n")}\n};\n`;
}
