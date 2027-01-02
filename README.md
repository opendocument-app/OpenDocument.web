# OpenDocument.web

The web viewer of **OpenDocument Reader**, published as
[`@opendocument/viewer`](https://www.npmjs.com/package/@opendocument/viewer). It
opens, shows, edits and saves documents in the browser with
[`@opendocument/odr-core`](https://www.npmjs.com/package/@opendocument/odr-core),
the C++ engine of the apps compiled to WebAssembly. Nothing is uploaded.

[opendocument.app](https://github.com/opendocument-app/website) and the
[desktop app](https://github.com/opendocument-app/OpenDocument.desktop) use it.
How to use it in an app, and how its code is laid out, is in
[`viewer/README.md`](viewer/README.md).

## Running it

Node 22.18+ (see `.nvmrc`).

```sh
npm install
npm run try            # the viewer at /, and with several documents at /tabs.html
npm run check          # the types
npm test               # the unit tests
npm run test:browser   # the try-out pages in the installed Chrome
```

`?lang=de` shows the try-out pages in another language.

| Path | What |
|---|---|
| [`viewer/`](viewer) | the package, with its tests |
| [`try/`](try) | two small pages that show it, with a sample of each format |
| `scripts/translate.py` | fills missing or changed translations, one `claude -p` per language and a review pass |

## A new or changed string

Change `viewer/src/strings/en.json`, use it with `t('section.key')`, and run
`scripts/translate.py`. It translates only the keys that are missing or whose
English changed since. Until it runs, the English shows.

A new language also goes into `viewer/src/common/languages.ts` and `LANGUAGES` in
the script.

## Things that are easy to break

- **The renderer is not bundled.** An app serves the files of the core and says
  where, because the glue finds its `.wasm` through `import.meta.url`. Keep both
  in a folder per version, so they never come from different releases.
- **The renderer loads on first use**, never on page load: it is about 8.5 MB.
- **The document frame is sandboxed with `allow-scripts` and `allow-modals`
  and no `allow-same-origin`.** The scripts of a document run in an opaque
  origin and cannot reach the page, and the page cannot reach into the frame, so
  everything goes over `postMessage`. Without `allow-modals`, the browser ignores
  `print()` in the frame.
- **`frame-bridge.js` adds what the core does not report.** It is inlined as a
  string and must never contain a closing `</script>` tag.
- **The format list comes from `odr.fileTypes()`**, not from the stores.

How editing works is described in the core's
[editing design doc](https://github.com/opendocument-app/OpenDocument.core/blob/main/docs/design/editing.md).

## Release

A GitHub release with the tag `v<version>` publishes the package.
