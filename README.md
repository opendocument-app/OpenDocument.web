# opendocument.app

The website for **OpenDocument Reader** — one page, plus a privacy policy, plus
a live demo that renders whatever document you drop on it using the same engine
the apps use.

Replaces the Webflow export that used to live in
[OpenDocument.fx](https://github.com/opendocument-app/OpenDocument.fx). That
repository still owns three Cloud Functions from 2020 (`inspectMime`,
`download`, `deleteOldFilesPeriodic`) which nothing on the site ever called;
once this is live it should be archived, or a `firebase deploy` run from it will
overwrite what this repository publishes.

## Running it

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # -> dist/
npm run preview  # serve dist/
```

Node **22.12+** (Astro 7). `.nvmrc` pins it; `nvm use` picks it up, and CI reads
the same file.

**The viewer only works under `preview`, not `dev`.** The renderer is imported
from `public/odr/` at runtime, and Vite's dev server refuses to serve a
`public/` file through its module pipeline — it rewrites the import to
`/odr/index.js?import` and answers 500, so the demo reports that the renderer
could not be loaded. `@vite-ignore` does not help; the query is injected at
runtime, after the comment has done its job. Everything else on the page is
fine in `dev`; check the viewer with `npm run build && npm run preview`.

## What is where

| Path | |
|---|---|
| `src/pages/index.astro` | the single page — composes the sections below |
| `src/pages/privacy.astro` | the privacy policy, carried over verbatim from the author's blog |
| `src/pages/tryit.astro` | the viewer with the whole window to itself |
| `src/pages/web.astro` | the installable web app: the same viewer, with a manifest and a service worker |
| `src/components/viewer/AppHome.astro` | the start screen of the web app, in place of the drop zone |
| `src/scripts/web-app.ts` | what makes `/web` an app: launched files, the install button, updates |
| `public/web.webmanifest` | the manifest of the web app |
| `src/scripts/viewer.ts` | the viewer itself — one implementation, mounted by both |
| `src/components/viewer/` | the markup those two share: the idle panel and the bar |
| `src/components/Demo.astro` | the viewer as one section of the homepage |
| `src/components/StoreBadge.astro` | official Play / App Store / F-Droid / Obtainium artwork, aligned |
| `src/data/links.ts` | every outbound URL, in one place |
| `src/styles/global.css` | the design tokens |
| `src/scripts/read-aloud.ts` | the voice that reads a document aloud |
| `src/scripts/frame-bridge.js` | the one script of ours inside the frame; the viewer's other half |
| `public/samples/` | one sample document per format, the same content saved as each |
| `scripts/sync-odr.mjs` | vendors the wasm renderer into `public/odr/` |
| `scripts/web-sw.js` | the service worker of the web app, as a template |
| `scripts/build-web-sw.mjs` | writes `dist/web-sw.js` from the template after the build |

## The demo

[`@opendocument/odr-core`](https://www.npmjs.com/package/@opendocument/odr-core)
is the C++ engine compiled to WebAssembly. A dropped document is decoded and
laid out in the browser and shown in a sandboxed `srcdoc` iframe. Nothing is
uploaded — the page's `connect-src 'self'` makes that checkable in devtools
rather than merely claimed.

Several things about it are deliberate and easy to undo by accident:

- **The renderer is not bundled, and its path carries its version.**
  `prebuild` copies `index.js`, `odr-core.mjs` and `odr-core.wasm` into
  `public/odr/<version>/`, and the page imports `/odr/<version>/index.js` at
  runtime — `astro.config.mjs` reads the same manifest and defines the version
  into the bundle. The emscripten glue locates its `.wasm` sibling through
  `import.meta.url`, which survives being copied but not being passed through a
  bundler; that resolution is also why the version is a *directory* rather than
  a query string, which the glue would not carry to its siblings.
  `public/odr/` is generated, so it is gitignored — npm is the source of truth
  for the version. **One version is ever on the site**: `/odr/index.js` is a
  generated forwarder to it, for html cached from before a release, and there
  is no second copy of anything to be half loaded from.
- **It loads on interaction, never on page load.** The wasm is 6.5 MB (about
  2.4 MB gzipped), many times the rest of the page put together. The first
  drop, file pick or sample click is what fetches it.
- **The frame runs the renderer's scripts, and has no origin.** The iframe is
  sandboxed with `allow-scripts` and *without* `allow-same-origin`, which is
  the arrangement core's own readme recommends for untrusted input: the
  renderer's scripts — the text editor, the cell overlay, the pdf annotator,
  the zoom — run inside the document, and the document runs in an opaque
  origin, so a `javascript:` link in a dropped file runs there and reaches
  nothing of this page. The price is that this page cannot reach in either:
  `contentDocument` is null. So the one script of ours in the frame,
  `src/scripts/frame-bridge.js`, is appended to the markup before it mounts
  and talks to `viewer.ts` over `postMessage` in both directions. It takes
  commands in — zoom, the editing mode, a format, a slide gesture, a page to turn to, a
  marking tool, a search, and the two requests whose answers a save is made of. The renderer's `odr.on*` callbacks
  do not pass through it. The viewer renders with
  `hostMessageHandler: 'odrHost.post'`, and core's `host-bridge.js` sends every
  callback to that function as one JSON `{type, detail}` string. The viewer
  writes `odrHost` first in the head, so the function exists before core's
  scripts run, and a callback that comes before the bridge runs is not lost. It is inlined as a string (`?raw`), so it is plain
  javascript and must never contain a closing script tag. This is also why
  `script-src` carries `'unsafe-inline'`; see the notes on `firebase.json`.
- **The renderer fits and zooms the document itself.** No width is passed to
  `open`: the css states `--odr-fit: auto`, the renderer's viewport script
  measures the frame it landed in, refits on a resize or a rotation, and
  reports every change through `odr.onZoomChange`. The zoom bar sends
  `setZoom` and `resetZoom` and shows what comes back.
- **A sheet is capped at 50,000 cells.** The markup goes into `srcdoc` as one
  string, so a sheet costs this page's memory rather than a stream the browser
  can page through, and a styled ODS runs ~226 bytes a cell — core's own
  500,000-cell default is ~108 MB for one sheet. At 50,000 the worst sheet in
  the test corpus is 10.8 MB and about fourteen seconds in a browser, and an
  ordinary 40,000-cell XLSX is untouched and opens in well under a second.
  `sheetCut` says what was left out, and the demo says so above the frame. The
  apps have no such cap.
- **Fragment links in the frame are taken by the bridge.** A `srcdoc`
  document resolves urls against *this page*, so a PDF's `#p2` pointed at
  `https://opendocument.app/#p2`, and a click replaced the document with an
  error page. One click listener on the document scrolls the frame instead,
  also for the links that a lazy chunk or pagination adds later. Core removes
  the `href` of a relative link and loads no image that a document names
  outside itself, because the site leaves `allowExternalContent` off. An
  external link keeps `target="_blank"` and stays inert against the missing
  `allow-popups`.
- **A format with no signature is asked for by name.** Everything else core
  detects from the bytes. Markdown is the exception — a `.md` is text and reads
  as text — so the demo maps the extension to the type for any format whose
  `detectByContent` is false and which renders. Hard-coding `md` would rot; this
  does not.

### The samples

`public/samples/` holds one document per format, all the same three pieces of
content: a text document, a budget sheet with formulas, a three-slide deck and
a drawing, hand-written as flat ODF and saved by LibreOffice as ODT, DOCX, DOC,
RTF and PDF; ODS, XLSX, XLS and CSV; ODP, PPTX and PPT; ODG — plus a TXT and an
MD written by hand, and the DOCX, XLSX and PPTX saved again by Pages, Numbers
and Keynote. One per format because what the engine can do depends on the
format it is handed, and the idle panel's chips say so: a pen on the ones that
edit and save, a marker on the PDF, a tooltip on each. The sources are not
kept; regenerating one is a `soffice --headless --convert-to` away.

Under the samples, seven buttons open an empty ODT, ODS, ODP, ODG, DOCX, XLSX
or PPTX. The viewer makes it with `odr.create` and turns the edit mode on at
once, and a save downloads it as `Untitled.<ext>`. A new presentation is one
title slide on a 16:9 page; a new drawing is one blank A4 page.

### Two mounts, one viewer

`src/scripts/viewer.ts` is the whole thing; `Demo.astro` and `tryit.astro` are
two sets of markup around it, found by `data-viewer-*` attributes so a layout
can leave a control out rather than having to carry it. One viewer per page:
the drop target is the window, so a second mount would open the same file
twice.

Every mount shows a text document as pages (`textDocumentPagination`, with
`textDocumentMargin` for while pagination steps aside): the page breaks them as
a word processor does, near the viewport as the reader scrolls, with the
headers and footers of each, and reflows them while they type.

**`/tryit` has no site header.** The bar the demo draws above a document is
the page's only furniture, with the mark on its left as the way back. So the
document half of that bar carries `data-viewer-open` and is toggled with the
frame; inside the demo, where the whole bar is hidden until something
renders, that costs nothing.

The full-screen page starts empty on purpose: a navigation drops the wasm heap
the document lives in, so the link out of the demo cannot carry it over and
says so in its `title`.

### A password is asked for in the panel

If `isPasswordEncrypted()` is true after `open`, the panel shows a password
field in place of the samples. The viewer calls `decrypt()` in the wasm, so the
password does not leave the page. A `WrongPassword` keeps the same document
open and asks again. Cancel, Escape, or another file ends the prompt. Core
7.7.0 decrypts ODF, docx, xlsx and pptx (agile and standard encryption), doc,
xls and ppt (RC4, RC4 CryptoAPI, and XOR for xls), and Pages, Numbers and
Keynote.

An encrypted document gets no pen. The pen needs `isSavable(true)`, which asks
for a save with the password, and core answers no for every format today. A
save without the password would give a copy that anyone can open. If core
starts to answer yes, the pen comes back, and the save passes the password.

### The frame is given the colour its document chose

The renderer paints its canvas on the document's `body` — white behind
reflowing text, `#525659` behind paginated pages — and a body background
normally propagates to the frame's canvas, which is what a rubber-band scroll
past either end paints. It stops propagating the moment a `zoom` is written
onto that same body, and the overscroll then revealed the frame host's own
light `bg-surface-container` behind a dark page canvas. The bridge reports the
body's computed background in its `ready` message and the viewer copies it
onto the `iframe` element — on the element rather than the document's root, so
what is shown stays exactly as the renderer wrote it.

### Editing, marking, and what the pen does

Editing is one mode every format shares
([`docs/design/editing.md`](https://github.com/opendocument-app/OpenDocument.core/blob/main/docs/design/editing.md)
in the core repository): the render writes an address on every run and
paragraph, `odr.editing` on the page owns the mode, the operation log, undo
and the refusals, and each format attaches its own editor — the caret editor
for a text document (with bold, italic, underline, strikethrough, highlight,
colour and size), the cell overlay for a sheet and a csv, a plain editor for a txt. A
pdf has `odr.annotation` instead: five kinds of mark, drawn in the page, written into the file by
`annotate()` as an incremental update. The bar has a pen and a disc for all of
it.

- **The pen only appears where a change can be saved.** `odr.fileTypes()`
  reports `edit` and `save` for odt, odp, odg, docx, pptx, ods, xlsx, csv and txt,
  and `annotate` for pdf. The type is looked up before `open`, so `editable:
  true` — which writes the addresses and the editor script — is only asked for
  where it leads somewhere. After opening, `isEditable()`/`isSavable()` and
  `isAnnotatable()` answer for the document itself, and the bridge's `ready`
  message answers for the markup that was actually rendered. Any of them
  saying no is the same honest thing: no pen. A txt answers the same calls as
  a document: its log is `insertText` and `deleteText` at offsets into the whole text, and
  `save()` writes UTF-8.
- **The mode starts off, and the pen turns it on in the frame.** The rendered
  markup is not editable on sight — 7.0.0's `editable` writes scaffolding, and
  `odr.editing.enable()` is what writes `contenteditable`. The pen sends
  `edit`, the page answers with `onEditModeChange`, and that answer is what
  flips the button; a refused `enable()` comes back the same way with a
  reason. For a pdf the pen only shows the marking tools, and the button flips
  here, because the annotator has no mode to report. It reports the count of
  pending marks on `odr.onAnnotationChange` instead, and that count drives
  undo and the disc. Escape inside the frame sends the mode off, unless
  something in the frame took the key first.
- **The strip under the bar is the host's buttons.** For a text document:
  bold, italic, underline, strikethrough, a text colour, a highlight with a
  colour of its own, a size, and the four alignments, each a `toggle` or a
  `format` sent to the page, with `onSelectionChange` painting what the
  selection has. A sheet gets the same buttons for its selected cells (a
  shift click, a shift arrow, a drag or a header), with a cell fill in place
  of the highlight and no justify, because a cell takes neither. A second
  press on a pressed alignment sends `align: null`, which sets the cells back
  to the alignment of their value type. A sheet also gets six row and column
  buttons, which call `odr.editing.insertRows`, `deleteRows`,
  `insertColumns` and `deleteColumns`, one undo step each. A csv gets those
  and no format buttons, because a csv states no style: the bridge reads
  `data-odr-sheet-styles` on the body and reports it as `sheetStyles`. For a pdf:
  the five tools, each with a colour of its own. With text selected, a tool
  marks it once; without a selection, a press arms the tool and a second press
  disarms it. Core owns that logic: a button calls
  `odr.annotation.press`, and a new colour calls `odr.annotation.recolor`. A
  second press on a colour's arrow closes its picker. Undo and redo for both,
  driven by `onEditChange`; a pdf has undo only. A txt gets a hint and no
  format buttons, because plain text has no styles. An armed tool marks each
  selection as it is made, through `pdfAnnotationMarkOnSelection` in the
  config. The render sets `pdfEnforcePermissions`, so a pdf that refuses a
  copy refuses it here too, and a pdf whose `permissions()` refuse a change
  to its annotations gets no marker. The buttons
  cancel their `mousedown` so the frame keeps the focus and the selection.
- **A refusal is a sentence of ours.** The page reports a reason and a message
  meant for a console; `REFUSALS` in the viewer holds the wording a visitor
  sees, keyed by reason, because a host owns the wording.
- **A sheet computes in the page.** An editable ods or xlsx page carries
  core's page module (about 760 KB more markup), so a commit, an undo, a
  redo and a row or column edit show the new results at once. A cell takes a
  typed formula such as `=SUM(B2:B4)`. The bridge calls
  `odr.editing.loadFormulas()` when the pen turns the mode on, so the first
  edit does not wait for the module. Only a cell that the evaluator has no
  answer for reaches `onCellsStale`, and it gets a persistent note.
- **A sheet is recalculated when it is saved.** The save calls
  `recalculate()` before `save()`. Only if the page left stale cells, and the
  result names any cell, does the viewer render the document again and turn
  the edit mode back on. Otherwise the frame stays as it is, because the page
  already shows the results. A cell that core cannot compute gets a note that
  a spreadsheet app computes it.
- **The search is the page's.** Core lays out only the parts of a document
  near the viewport (`lazyLayout`, on by default), so the find of the browser
  misses the rest. The search button and Ctrl+F in the frame open a strip
  that sends the text to `odr.search`, `searchNext` and `searchPrevious`
  through the bridge. The page marks the hits, and `onSearchChange` sends the
  count back as `searchChange`.
- **Reading aloud is split in two.** `odr.readAloud` in the page picks the
  next block and highlights the word; `src/scripts/read-aloud.ts` speaks it
  with the `speechSynthesis` of the browser and reports where it is. It uses
  only voices with `localService`, because the others of Chrome and Edge send
  the text to a server. Without such a voice there is no speaker button. The
  strip has a list of the voices, because few documents state a language.
- **A save is two questions and a download.** `getOperations` or
  `getAnnotations` goes into the frame, the envelope comes back as a json
  string, and it goes into `edit()` + `save()` or into `annotate()` as that
  string, because the binding is a `std::string` and an object throws
  `BindingError`. The bytes go into a `blob:` and out through an `<a download>` under
  the name the document was opened as. After an edit is saved, `committed`
  resets the page's log; after a pdf is saved, the marks stay pending, because
  `annotate()` writes onto the original bytes and a second save has to carry
  them all again.
- **A presentation gets slide buttons.** A new slide from a layout picked in
  the select beside it (the document's own layouts, which the page lists as
  `odr.editing.slideLayouts()`), a text box, and the slide moved up, down or
  removed. Each is one gesture of `odr.editing` and one undo step. They act
  on the slide the caret is in, or else on the one `odr.getPage()` reports,
  the one at the top of the frame; the bridge works that out, because core
  takes only the selection. A drawing gets the text box alone, because its
  page has no slide templates. A text box goes in the upper middle of the
  page, in centimetres from the page's own size. Core 7.10.0 outlines every
  text box in the editing mode, the one the caret is in solid, and gives an
  empty one an "Add text" prompt; that is core's styling and default prompt,
  so the page sets nothing.
- **A workbook shows one sheet at a time, under tabs.** It is rendered with
  `pageLayout: single`, the tabs come from the engine's views (every view
  after the first is a sheet), a click sends `odr.setPage`, and the page's
  `pageChange` is what presses a tab. The grid goes on past the content
  (`spreadsheetGrid`, on by default), so a cell anywhere can be typed into,
  and Ctrl with an arrow jumps as in a spreadsheet app.
- **Sheets are added, moved and removed by the engine.** The page has no
  gesture for a sheet, so the viewer asks the page for its log, applies it
  with `edit()`, makes the change on `asSpreadsheet()`, and renders again at
  the sheet it left. The engine then holds edits that no file has, so the
  disc stays on until a save. These are no undo step, so a removal asks for
  a second press.
- **Unsaved changes are warned about once.** Closing the document, or opening
  another, says so above the frame and lets the second attempt through. The
  page blocks on no dialog.

## The web app

`/web` is the viewer as an installable app (a PWA). It is an experiment next
to the store apps, not a replacement for them, so it is offered only on a
computer.

- **The scope is `/web`.** The manifest and the service worker cover only this
  page. The homepage and `/tryit` register no worker, so a visitor of the
  website never downloads the renderer (about 6 MB) for later.
- **It looks like an app, not like the demo.** `AppHome.astro` is its start
  screen: "New" tiles by type (text document, spreadsheet), each with the
  formats `odr.create` makes for it (ODT or DOCX, ODS or XLSX, ODP or PPTX,
  and ODG for a drawing). Then "Open a file…",
  and the recent files. It has no samples. It carries the same
  `data-viewer-*` elements as `Panel.astro`, so the viewer needs no second
  code path. The title of the window follows the open document.
- **New documents get a file on the first save.** With `saveInPlace`, the
  first save of a blank document asks where to put it
  (`showSaveFilePicker`), and later saves write there. Without the picker, the
  save is a download.
- **Recent files** are kept as file handles in IndexedDB (`odr-web`). A click
  asks the browser for access to the file again. Chromium only; the list is
  hidden elsewhere.
- **Shortcuts.** The menu of the app icon has "New text document", "New
  spreadsheet" and "New presentation", which open `/web?new=odt`,
  `/web?new=ods` and `/web?new=odp`.
- **One cache holds one build.** `scripts/build-web-sw.mjs` runs as
  `postbuild`. It lists the page, `/_astro/*`, `/odr/<version>/*` and the
  icons, and it names the cache by a hash of their contents. The
  worker serves those files only from its cache, so the page, the glue and the
  wasm always come from the same build. This is the same rule as the versioned
  `/odr/` path, for the same reason.
- **An update waits.** A new build installs a new worker next to the old one.
  The page shows "A new version is ready" with a restart button. If the user
  does not restart, the new version starts the next time the app opens. A
  restart reloads the page, so an open document closes.
- **Files from the operating system.** The manifest has `file_handlers` for
  the document formats of the engine (not its images, audio or video). The
  page takes the files from `launchQueue`. Chromium on a computer only.
- **A save writes back to the file** where the browser gave the page a handle:
  a file from the launch queue, from `showOpenFilePicker`, or from a drop. The
  viewer does this only when it is mounted with `saveInPlace`, which only
  `/web` does. If the browser refuses the write, the save is a download again.
- **Install.** The button in the bar shows only on a computer and only after
  `beforeinstallprompt` (Chrome, Edge). Safari 17 and later on macOS gets an
  "Add to Dock" hint. The manifest has `prefer_related_applications`, so Chrome
  on Android offers the Play Store app instead of the web app.
- **The platform of the visitor.** An inline script in `Base.astro` puts
  `data-platform` (`android`, `ios`, `desktop`) on `<html>` before the body
  paints. The "Get the app" button (`getApp` in `src/data/links.ts`) and the
  order of the store badges read it with Tailwind's `in-data-[platform=…]`
  variants. When the desktop app ships, change `primary.desktop` and the
  desktop entry of `getApp`.

To test the worker, use `npm run build` and `npm run preview`. `astro dev`
registers no worker. In Chrome, DevTools → Application shows the manifest, the
worker and the cache.

## Deployment

Pushes to `main` build and deploy to Firebase Hosting via
`.github/workflows/deploy.yml`; pull requests from this repository get their own
preview channel that expires after 14 days. The project is
`admob-app-id-9025061963` — the same one that already serves the domain, so
nothing about DNS changes.

The workflow needs one repository secret:

- `FIREBASE_SERVICE_ACCOUNT` — the JSON key of a service account with the
  *Firebase Hosting Admin* role. `firebase init hosting:github` generates one,
  or create it in the Google Cloud console and paste the whole JSON in.

### Notes on `firebase.json`

JSON has no comments, so the reasoning lives here:

- **`script-src` allows `'wasm-unsafe-eval'` and `'unsafe-inline'`.** The
  first compiles the module and nothing more: odr-core is linked with
  emscripten's `-sDYNAMIC_EXECUTION=0`, so embind builds its invokers without
  `new Function`. The second is for the frame, which inherits this policy:
  the renderer writes its scripts inline into every document — the editor,
  the annotator, the zoom — and the bridge is inline too, so refusing inline
  script is refusing everything the pen does. It could not be narrowed to
  hashes, because the frame has an opaque origin and a `blob:` or `'self'`
  script would not load there. The page itself has one inline script, the
  platform check in `Base.astro`, which must run before the body paints.
  Astro bundles the rest. What `'unsafe-inline'` also permits, a `javascript:` url
  in a dropped document, runs in the frame's opaque origin and reaches
  nothing — see the demo.
- **`frame-src blob:`** is left over from the `blob:` URL the demo used to
  mount a document with; it goes in through `srcdoc` now, which needs nothing
  from this directive. Harmless, and untested to remove — the demo is what
  would tell you.
- **`/_astro/**` is immutable for a year** — Astro fingerprints those filenames.
  **`/odr/<version>/**` is immutable for a year too**, because the version is in
  the path. It used to be one stable path cached for a day, which cost 6.12.0's
  save buttons their first day on the site — the page had them and the renderer
  the browser kept did not — and then broke opening a document altogether, when
  a refreshed wrapper met the wasm still in cache and called a binding that was
  not there. Three files under one path are three cache entries on their own
  clocks; a version per directory is the only thing all three inherit. A `?v=`
  would not do it: the glue resolves its siblings from `import.meta.url`, and a
  relative resolution drops the query, so the wasm would still come from the
  old entry.
- **`/odr/index.js` is `no-store`.** It is the generated forwarder to the
  current version — two `export` lines, no renderer of its own — and a cached
  copy of it could pin a version, which is the whole thing being avoided.
- **`/web-sw.js` and `/web.webmanifest` are `no-cache`.** The browser must see
  a new worker and a new manifest as soon as a build is live. The manifest
  also gets `application/manifest+json`.
- **`/app-ads.txt`** is served as plain text and cached for an hour. It carries
  the AdMob publisher line (`pub-8161473686436957`) and must stay reachable at
  the domain root, or ad revenue on the free apps breaks. It is not decoration.

## Content

The copy descends from the store listings. Three details worth keeping straight:

- The store identifiers do not line up across platforms —
  `at.tomtasche.reader` is the **free** app on Android and the **paid** app on
  iOS. `src/data/links.ts` says so at more length; pick links by edition and
  platform, never by recognising an id.
- The download buttons point at the **free** edition on both platforms. The old
  site linked the paid iOS listing instead.
- **The format list is the engine's, not the store's.** The store listing claims
  EPS, DXF, PSD and HTML; core has no type for the first three at all, and as of
  6.11.0 it stops claiming HTML output for PSD — the `<img>` never painted, so
  the app showed a blank page. `Formats.astro` lists what
  `odr.fileTypes()` says renders. When they disagree, the store listing is the
  one to fix.

## Design

The palette is the Android app's Material 3 roles, copied from
`OpenDocument.droid/app/src/main/res/values/colors.xml` and its `values-night`
counterpart, so the site and the app look like the same product. The three
accent colours are sampled from the launcher icon's stacked pages and stand for
text / spreadsheet / presentation throughout.

Dark mode follows `prefers-color-scheme` alone — the tokens flip, nothing else
does. There is no webfont: a page whose argument is that nothing leaves your
machine should not open a connection to a font CDN to make it.
