// The second part of the page script, for a book that asks for the site
// header or for figures that open large (config keys `header`, `images.zoom`).
// It is a bundle of its own (assets/site.js), loaded only by such a book, so
// the script every other book gets (main.ts) stays as it is.

import { mountThemeButton } from "./theme.ts";
import { mountZoom } from "./zoom.ts";

mountThemeButton();
mountZoom();
