/*
  Every outbound URL the page uses, in one place.

  Careful with the two editions: both open every format. The free app carries
  advertisement and keeps the larger edits (formatting, formulas, rows and
  columns, PDF marks past the highlighter) for Pro, after a 7-day trial of it;
  a yearly pass unlocks them there. The paid one has every tool and no ads. The store
  identifiers do NOT line up across platforms — `at.tomtasche.reader` is the
  *free* app on Android and the *paid* app on iOS, because the two listings grew
  independently and neither can be renamed without losing its install base.
  Always pick a link by edition and platform, never by the id looking familiar.
*/

export const stores = {
  android: {
    free: 'https://play.google.com/store/apps/details?id=at.tomtasche.reader',
    paid: 'https://play.google.com/store/apps/details?id=at.tomtasche.reader.pro',
  },
  ios: {
    // `at.tomtasche.reader.lite1`
    free: 'https://apps.apple.com/app/id1510195065',
    // `at.tomtasche.reader`
    paid: 'https://apps.apple.com/app/id1452061743',
  },
  fdroid: 'https://f-droid.org/packages/at.tomtasche.reader',
  /*
    Obtainium installs from the GitHub release rather than a store, so this is
    not a listing url but the app's whole configuration, url-encoded: the
    package id, the repository to track, and the name to show. Wrapped in
    apps.obtainium.imranr.dev/redirect so a visitor without Obtainium gets a
    working "get it" page instead of a dead obtainium:// link. The id is the
    foss build's, `at.tomtasche.reader.foss` — a different app from the two
    above, and deliberately so; see the droid repo's readme.
  */
  obtainium:
    'https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22at.tomtasche.reader.foss%22%2C%22url%22%3A%22https%3A%2F%2Fgithub.com%2Fopendocument-app%2FOpenDocument.droid%22%2C%22author%22%3A%22opendocument-app%22%2C%22name%22%3A%22OpenDocument%20Reader%22%7D',
} as const;

/*
  The store links of a page, tagged with where the visit came from, so the
  stores can count installs per page and language. Google Play reads the
  `referrer` (UTM, url-encoded) and shows its page in `hl`. The App Store
  counts `ct` under the provider token `pt` in App Store Connect, Analytics,
  Campaigns. It has no reliable language parameter: `l=` is dropped or
  rewritten by its redirect, so the App Store shows its page in the language
  of the visitor's storefront.
*/
export function tagged(url: string, campaign: string, store: string) {
  if (url.startsWith('https://play.google.com/')) {
    const referrer = `utm_source=opendocument.app&utm_medium=website&utm_campaign=${campaign}`;
    return `${url}&hl=${store}&referrer=${encodeURIComponent(referrer)}`;
  }
  if (url.startsWith('https://apps.apple.com/')) {
    return `${url}?pt=119707915&ct=${encodeURIComponent(campaign)}`;
  }
  return url;
}

/**
 * What the download buttons point at. Both platforms show the free edition.
 * `campaign` is `<page>-<language>`, `store` the language for Google Play.
 */
export function primaryFor(campaign: string, store: string) {
  return {
    android: tagged(stores.android.free, campaign, store),
    ios: tagged(stores.ios.free, campaign, store),
    androidPaid: tagged(stores.android.paid, campaign, store),
    iosPaid: tagged(stores.ios.paid, campaign, store),
    fdroid: stores.fdroid,
    obtainium: stores.obtainium,
    /* A computer gets the web app, until there is a desktop app. When it ships,
       point this at its download, and change the words of `nav.openWebApp`. */
    desktop: '/web',
  } as const;
}

/*
  The one "get the app" button, per platform. `Base.astro` puts the platform
  of the visitor on <html> as `data-platform`, and the button for that
  platform shows. `fallback` is for a visitor without JavaScript, and for a
  phone that is neither Android nor iOS. `label` is a key of the strings.
*/
export function getAppFor(links: ReturnType<typeof primaryFor>, download: string) {
  return [
    { platform: 'android', href: links.android, label: 'nav.getApp', external: true },
    { platform: 'ios', href: links.ios, label: 'nav.getApp', external: true },
    { platform: 'desktop', href: links.desktop, label: 'nav.openWebApp', external: false },
    { platform: 'fallback', href: download, label: 'nav.getApp', external: false },
  ] as const;
}

export const packages = {
  npm: 'https://www.npmjs.com/package/@opendocument/odr-core',
  pypi: 'https://pypi.org/project/pyodr/',
  github: 'https://github.com/opendocument-app',
} as const;

/* Guides and the API reference of the engine, published from the core repository. */
export const docs = 'https://docs.opendocument.app/';

export const guides = {
  javascript: `${docs}bindings/javascript/`,
  python: `${docs}bindings/python/`,
  cpp: `${docs}cpp-setup/`,
} as const;

export const repos = {
  org: 'https://github.com/opendocument-app',
  core: 'https://github.com/opendocument-app/OpenDocument.core',
  wasm: 'https://github.com/opendocument-app/OpenDocument.core/tree/main/wasm',
  droid: 'https://github.com/opendocument-app/OpenDocument.droid',
  ios: 'https://github.com/opendocument-app/OpenDocument.ios',
  js: 'https://github.com/opendocument-app/OpenDocument.js',
  py: 'https://github.com/opendocument-app/OpenDocument.py',
} as const;

/* The GitHub Sponsors page for the organisation, not for a single repository. */
export const funding = {
  sponsors: 'https://github.com/sponsors/opendocument-app',
} as const;

export const contact = {
  support: 'mailto:support@opendocument.app',
  /* Hosted here rather than on the author's blog, which is where the old site
     pointed. The wording is carried over unchanged; see `pages/privacy.astro`. */
  privacy: '/privacy',
} as const;
