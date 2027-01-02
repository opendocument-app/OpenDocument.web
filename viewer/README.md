# @opendocument/viewer

The document viewer of OpenDocument Reader: it opens, shows, edits and saves a
document with [`@opendocument/odr-core`](https://www.npmjs.com/package/@opendocument/odr-core).
It has no framework. Its markup is HTML from TypeScript functions, and its code
finds the controls in it by their `data-viewer-*` attributes.

| Folder | What | May import |
|---|---|---|
| `strings/` | every string, one file per language; `en.json` is the source | – |
| `common/` | strings, controls, popups, stored settings | `strings` |
| `markup/` | the markup, for a build or a page | – |
| `page/` | the sandboxed frame of a document, with its calls and events | `common` |
| `tools/` | what acts on the page: formats, colors, search, sheet tabs, marks | the above |
| `document/` | one open document: opening, saving, unsaved changes, overview | the above |
| `shell/` | the start screen, and several documents in tabs or side by side | the above |
| `browser/` | the platform of a web page | `document` and below |

`tests/border.test.ts` keeps it that way.

An app gives the `document` and `shell` folders a `Platform`
(`src/document/host.ts`): an engine, a place for files, and a place for unsaved
changes. `browserPlatform()` is the one of a web page.
