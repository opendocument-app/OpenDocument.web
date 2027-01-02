/*
  Where the site serves the renderer, which `scripts/sync-odr.mjs` copies there.
  It is under its version: its files find each other by their address, and a
  cached one beside a new one would be a broken renderer. `astro.config.mjs`
  defines the version.
*/
declare const __ODR_VERSION__: string;

export const engineUrl = `/odr/${__ODR_VERSION__}/index.js`;
