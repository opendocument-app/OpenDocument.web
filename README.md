# opendocument.app

The website for **OpenDocument Reader**: the homepage, a privacy policy, a demo
that renders a dropped document in the browser, and `/web`, the same viewer as
an installable web app. The renderer is
[`@opendocument/odr-core`](https://www.npmjs.com/package/@opendocument/odr-core),
the apps' C++ engine compiled to WebAssembly. Nothing is uploaded.

## Running it

Node 22.18+ (see `.nvmrc`).

```sh
npm install
npm run dev                        # http://localhost:4321
npm run build && npm run preview   # needed to test the viewer and /web
npm run check && npm test          # the types, and the unit tests
npm run test:browser               # the viewer in the installed Chrome, after a build
```

The viewer does not work under `npm run dev`. Vite will not serve the
renderer's files from `public/odr/` as a module, so the demo reports that the
renderer could not be loaded. The service worker for `/web` is also only
registered in a build.

## Layout

| Path | What |
|---|---|
| `src/pages/` | `index` (homepage), `privacy`, `tryit` (full-window viewer), `web` (the PWA), and `[lang]/` for the homepage and `tryit` in every other language |
| `src/views/` | the homepage and `tryit`, shared by the English page and the translated ones |
| `src/i18n/en.json` | every string of the site, the viewer and the web app, by component; the source |
| `src/i18n/<lang>.json` | one translation per language, written by `scripts/translate-site.py` |
| `src/i18n/locales.ts` | the languages: path segment, hreflang, Open Graph locale, store language, name |
| `src/scripts/strings.ts` | the strings in the browser: the viewer's, and `/web` in the browser's language |
| `src/scripts/viewer/` | the viewer: `document-view.ts` puts an open document together, `session.ts` is its state, `start-screen.ts` opens one |
| `src/scripts/viewer.ts` | both in one place, for the homepage and `tryit` |
| `src/scripts/web/shell.ts`, `tab-bar.ts` | several documents on `/web`: a pane and a view each, the tabs, side by side |
| `src/scripts/autosave.ts`, `checkpoints.ts` | when unsaved changes are kept, and where in the browser |
| `src/scripts/frame-bridge.js` | the script injected into the document frame; tells `viewer/frame.ts` what core does not |
| `src/scripts/web/app.ts` | the PWA: launched files and shortcuts, with the recent files, the install button and the updates beside it |
| `src/scripts/viewer/markup/` | the markup of the viewer, as functions that return it; `chrome.ts` puts the bar and the strips together |
| `src/data/links.ts` | every outbound URL |
| `src/styles/global.css` | design tokens (the Android app's Material 3 colours) |
| `public/samples/` | one sample document per supported format |
| `tests/unit/`, `tests/browser/` | Vitest for the modules without a page, Playwright for the viewer |
| `scripts/sync-odr.mjs` | copies the renderer into `public/odr/<version>/` before dev and build |
| `scripts/build-web-sw.mjs` | writes the service worker into `dist/` after the build |
| `scripts/translate-site.py` | fills missing or changed translations, one `claude -p` per language and a review pass |

## Languages

English is at the root; every other language is under its own path,
`/de`, `/de/tryit`, with hreflang alternates, a canonical url and its own
title and description, written for what people search in that language.
Nothing redirects by `Accept-Language`: the footer links each language. The
privacy policy is English only. `/web` is one url for every language: it is
built in English and switches to the browser's language when it starts.

- **A new or changed string:** change `src/i18n/en.json`, use it with
  `t('section.key')` (`rich()` for a string with tags such as `<a>`), then run
  `scripts/translate-site.py`. It translates only the keys that are missing or
  whose English changed since (`scripts/translate-site.lock.json`), and a
  second agent reviews the whole file. Until it runs, the English shows.
- **A new language:** add it to `src/i18n/locales.ts` and to `LANGUAGES` in
  `scripts/translate-site.py`, and run the script with `--languages <it>`.
- **Markup in `/web`** is found by its English words when the page switches
  language. A string built from values needs `data-t` on its element; see
  `src/scripts/strings.ts`.

## Things that are easy to break

- **The renderer is not bundled.** It is copied to `public/odr/<version>/` and
  imported at runtime, because the emscripten glue finds its `.wasm` through
  `import.meta.url`. The version is a directory, not a `?v=` query, so the glue
  and the wasm can never come from different releases. `public/odr/` is
  generated and gitignored.
- **The renderer loads on first use**, never on page load: it is about 8.5 MB.
- **The document frame is sandboxed with `allow-scripts` and `allow-modals`
  and no `allow-same-origin`.** A dropped file's scripts run in an opaque
  origin and cannot reach the page. `allow-modals` is there for the print
  button: without it the browser ignores `print()` in the frame. The page
  cannot reach into the frame either, so everything goes over `postMessage`. The viewer renders with core's
  `hostOrigin`, which lets it call `odr.*` in the frame and hear its callbacks.
  `frame-bridge.js` adds what core does not report. That script is inlined as
  a string and must never contain a closing `</script>` tag.
- **The CSP in `firebase.json` needs `'wasm-unsafe-eval'` and
  `'unsafe-inline'`.** The renderer writes its editor scripts inline into the
  frame, and a frame with an opaque origin cannot load hashed or `'self'`
  scripts.
- **Caching:** `/_astro/**` and `/odr/<version>/**` are immutable; `/odr/index.js`
  (a forwarder to the current version) is `no-store`; the service worker and
  manifest are `no-cache`.
- **`/app-ads.txt` must stay at the domain root.** It carries the AdMob
  publisher line for the free apps.
- **Store links carry a campaign** (`<page>-<lang>`): `referrer` and `hl`
  for Google Play, `pt` and `ct` for the App Store. See `src/data/links.ts`.
- **Store IDs differ by platform.** `at.tomtasche.reader` is the free app on
  Android but the paid app on iOS. Pick links by edition and platform; see
  `src/data/links.ts`.
- **The format list comes from `odr.fileTypes()`**, not the store listing. If
  they disagree, fix the store listing.

How editing, saving, annotation and the rest of the viewer behave is
described in the code and in core's
[editing design doc](https://github.com/opendocument-app/OpenDocument.core/blob/main/docs/design/editing.md).

## Deployment

Pushes to `main` deploy to Firebase Hosting (project `admob-app-id-9025061963`)
via `.github/workflows/deploy.yml`. Pull requests get a preview channel for 14
days. The workflow needs one secret, `FIREBASE_SERVICE_ACCOUNT`: the JSON key
of a service account with the *Firebase Hosting Admin* role.

The old site lived in
[OpenDocument.fx](https://github.com/opendocument-app/OpenDocument.fx), which
should be archived: a `firebase deploy` from it would overwrite this site.
