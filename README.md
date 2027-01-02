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
| `src/i18n/en.json` | every string of the site, by component; the source. The viewer has its own in `viewer/src/strings/` |
| `src/i18n/<lang>.json` | one translation per language, written by `scripts/translate-site.py` |
| `src/i18n/locales.ts` | the languages: path segment, hreflang, Open Graph locale, store language, name |
| [`viewer/`](viewer) | the viewer, a package of its own that knows nothing of the site |
| `src/scripts/web/language.ts` | puts `/web` into the language of the browser |
| `src/scripts/web/app.ts` | the PWA: launched files and shortcuts, with the recent files, the install button and the updates beside it |
| `src/data/links.ts` | every outbound URL |
| `src/styles/global.css` | design tokens (the Android app's Material 3 colours) |
| `public/samples/` | one sample document per supported format |
| `tests/` | Playwright, for what the site adds to the viewer, on the built site |
| [`try/`](try) | two small pages of the viewer without the site, for its browser tests: `npm run try` |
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

- **A new or changed string:** change `src/i18n/en.json`, or
  `viewer/src/strings/en.json` for one of the viewer, use it with
  `t('section.key')` (`rich()` for a string with tags such as `<a>`), then run
  `scripts/translate-site.py`. It translates only the keys that are missing or
  whose English changed since (`scripts/translate-*.lock.json`), and a
  second agent reviews the whole file. Until it runs, the English shows.
- **A new language:** add it to `src/i18n/locales.ts` and to `LANGUAGES` in
  `scripts/translate-site.py`, and run the script with `--languages <it>`.
- **Markup in `/web`** is found by its English words when the page switches
  language. A string built from values needs `data-t` on its element; see
  `viewer/src/common/relabel.ts`.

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
- **The workers are served from `/web-workers/`**, because the service worker of
  `/web` answers only for what starts with its scope. Elsewhere, the app would
  not open a document offline.
- **Caching:** `/_astro/**`, `/web-workers/**` and `/odr/<version>/**` are immutable; `/odr/index.js`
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
