/*
  The renderer, and what it knows of file types.

  It is ~2.2 MB gzipped, so it is never part of the page load: the first drop,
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
import type { FileTypeInfo, Odr } from '@opendocument/odr-core';

const ENTRY = `/odr/${__ODR_VERSION__}/index.js`;

let loading: Promise<Odr> | null = null;

/** Loads once, whatever asks. A failure is not kept, so opening something
    again tries again. */
export function loadEngine(): Promise<Odr> {
  loading ??= import(/* @vite-ignore */ ENTRY)
    .then((m) => m.Odr.load() as Promise<Odr>)
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

export const typeInfo = (odr: Odr, fileType: number | undefined): FileTypeInfo | undefined =>
  odr.fileTypes().find((t) => t.fileType === fileType);

/* Only to look the type up, never to force it: `open` detects for itself, from
   the same bytes and name. The name is what tells markdown from plain text. A
   file it cannot place at all is not our problem here either - `open` says so
   in a moment, with a better message. */
export function detectedType(odr: Odr, bytes: Uint8Array, name: string): FileTypeInfo | undefined {
  try {
    return typeInfo(odr, odr.detect(bytes, name).fileTypes.at(-1));
  } catch {
    return undefined;
  }
}

/** The type a file name states by its ending, of those that can be shown. */
export const typeNamed = (odr: Odr, name: string) =>
  odr.fileTypes().find((t) => t.capabilities.translateHtml && t.extensions.includes(extensionOf(name)));

/** The type a blank document of this name is made as, where the engine can
    make one. */
export const blankType = (odr: Odr, name: string) =>
  odr.fileTypes().find((t) => t.capabilities.create && t.extensions.includes(extensionOf(name)));

/* Whether a checkpoint is still of the kind it was made of. A damaged one can
   pass as plain text. Edits can turn a csv into plain text, so any text will
   do for a text. */
export function sameKind(odr: Odr, kind: string | undefined, info: FileTypeInfo | undefined) {
  if (!kind || info?.mimeTypes[0] === kind) return true;
  const { text } = odr.enums.FileCategory;
  return info?.category === text && odr.fileTypes().some((t) => t.category === text && t.mimeTypes[0] === kind);
}
