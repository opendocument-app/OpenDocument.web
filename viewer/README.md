# @opendocument/viewer

The document viewer of OpenDocument Reader: it opens, shows, edits and saves a
document with [`@opendocument/odr-core`](https://www.npmjs.com/package/@opendocument/odr-core).
It has no framework. Its markup is HTML from TypeScript functions, and its code
finds the controls in it by their `data-viewer-*` attributes.

## Use

It needs `@opendocument/odr-core` beside it. The app serves the files of that
package and says where, because its WebAssembly cannot go through a bundler.

```ts
import { browserPlatform } from '@opendocument/viewer/browser';
import { viewerPage } from '@opendocument/viewer/markup';
import { mountViewer } from '@opendocument/viewer/shell';
import { t } from '@opendocument/viewer/strings';

root.innerHTML = viewerPage(t).toString();
mountViewer({ root, platform: browserPlatform({ engineUrl: '/odr/index.js' }) });
```

- **Several documents**, in tabs or side by side: `shellPage` and `startShell`.
- **Styles:** `@import '@opendocument/viewer/tailwind.css'` in an app with
  Tailwind 4. Without it, `@opendocument/viewer/viewer.css`, and the class
  `odr-viewer` on an element around the viewer. The colors are the CSS variables
  of `theme.css`.
- **Only the tools**, over a page that the app shows and saves itself:
  `editStrip` of `markup` and `createEditStrip` of `tools`. The app passes the
  calls on to `odr.*` in the page, and tells the strip what the page reports.
- **Only a document**, in a window of the app: `createDocumentView` and
  `createPanel` of `document`, with the markup of `chrome`, `overview` and
  `sheetTabs`. `run` takes what a menu of the app asks for.
- **Languages:** `addStrings(await languages.de())`, before the markup is made.

## Folders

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

`tests/unit/border.test.ts` keeps it that way.

An app gives the `document` and `shell` folders a `Platform`
(`src/document/host.ts`): an engine, a place for files, and a place for unsaved
changes. `browserPlatform()` is the one of a web page.

## Release

`node viewer/build.mjs` builds the package into `viewer/dist/`. A GitHub release
with the tag `v<version>` publishes it. Until 1.0, a minor version can change
what an app calls.
