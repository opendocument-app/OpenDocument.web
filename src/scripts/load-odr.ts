/*
  The renderer, for a worker: it works for seconds on a large document.

  It is ~3 MB gzipped, so it is never part of the page load: the first drop,
  pick or sample click pulls it in. It is served from `/odr/` rather than
  bundled - the emscripten glue resolves its `.wasm` sibling from
  `import.meta.url`, which survives being copied into `public/` untouched but
  not being run through a bundler.

  Under the version, because that same sibling resolution is what makes one
  stable path dangerous: the three files are three cache entries on their own
  clocks, and a visitor holding yesterday's glue beside today's wasm is a
  broken renderer rather than an old one. A versioned directory is a set of
  urls nothing has cached, so a release lands with the page that names it.
*/
import type { Odr } from '@opendocument/odr-core';

const ENTRY = `/odr/${__ODR_VERSION__}/index.js`;

let loading: Promise<Odr> | null = null;

/** Loads once, whatever asks. A failure is not kept, so asking again tries
    again. */
export function loadOdr(): Promise<Odr> {
  loading ??= import(/* @vite-ignore */ ENTRY)
    .then((m) => m.Odr.load() as Promise<Odr>)
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}
