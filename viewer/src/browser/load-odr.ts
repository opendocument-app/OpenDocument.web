/*
  The renderer, for a worker: it works for seconds on a large document.

  The app serves it and gives its address: the emscripten glue finds its
  `.wasm` beside itself, through `import.meta.url`, which a bundler breaks. The
  name of the worker is that address; see `workers.ts`.
*/
import type { Odr } from '@opendocument/odr-core';

let loading: Promise<Odr> | null = null;

/** Loads once, whatever asks. A failure is not kept, so asking again tries
    again. */
export function loadOdr(): Promise<Odr> {
  loading ??= import(/* @vite-ignore */ self.name)
    .then((m) => m.Odr.load() as Promise<Odr>)
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}
