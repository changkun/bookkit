declare module "virtual:film-registry" {
  import type { FilmDef } from "./films/kit.ts";
  export const FILMS: Record<string, () => Promise<{ default: FilmDef }>>;
}
