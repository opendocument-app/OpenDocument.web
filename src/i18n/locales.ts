/*
  The languages of the site. English is at the root; every other language is
  under its `segment`, and its strings are in `<segment>.json` beside this
  file. To add one, add it here and to `LANGUAGES` in
  `scripts/translate-site.py`, then run that script.

  `hreflang` is the BCP 47 tag search engines read, `og` the Open Graph
  locale, `store` the language the store links ask for, and `name` the
  language named in itself, for the switcher.
*/
export const LOCALES = [
  { segment: 'en', hreflang: 'en', og: 'en_US', store: 'en', name: 'English' },
  { segment: 'ca', hreflang: 'ca', og: 'ca_ES', store: 'ca', name: 'Català' },
  { segment: 'cs', hreflang: 'cs', og: 'cs_CZ', store: 'cs', name: 'Čeština' },
  { segment: 'da', hreflang: 'da', og: 'da_DK', store: 'da', name: 'Dansk' },
  { segment: 'de', hreflang: 'de', og: 'de_DE', store: 'de', name: 'Deutsch' },
  { segment: 'el', hreflang: 'el', og: 'el_GR', store: 'el', name: 'Ελληνικά' },
  { segment: 'es', hreflang: 'es', og: 'es_ES', store: 'es', name: 'Español' },
  { segment: 'et', hreflang: 'et', og: 'et_EE', store: 'et', name: 'Eesti' },
  { segment: 'fi', hreflang: 'fi', og: 'fi_FI', store: 'fi', name: 'Suomi' },
  { segment: 'fr', hreflang: 'fr', og: 'fr_FR', store: 'fr', name: 'Français' },
  { segment: 'ga', hreflang: 'ga', og: 'ga_IE', store: 'ga', name: 'Gaeilge' },
  { segment: 'hi', hreflang: 'hi', og: 'hi_IN', store: 'hi', name: 'हिन्दी' },
  { segment: 'hu', hreflang: 'hu', og: 'hu_HU', store: 'hu', name: 'Magyar' },
  { segment: 'id', hreflang: 'id', og: 'id_ID', store: 'id', name: 'Bahasa Indonesia' },
  { segment: 'it', hreflang: 'it', og: 'it_IT', store: 'it', name: 'Italiano' },
  { segment: 'ja', hreflang: 'ja', og: 'ja_JP', store: 'ja', name: '日本語' },
  { segment: 'ko', hreflang: 'ko', og: 'ko_KR', store: 'ko', name: '한국어' },
  { segment: 'nl', hreflang: 'nl', og: 'nl_NL', store: 'nl', name: 'Nederlands' },
  { segment: 'pl', hreflang: 'pl', og: 'pl_PL', store: 'pl', name: 'Polski' },
  { segment: 'pt-br', hreflang: 'pt-BR', og: 'pt_BR', store: 'pt-BR', name: 'Português (Brasil)' },
  { segment: 'ro', hreflang: 'ro', og: 'ro_RO', store: 'ro', name: 'Română' },
  { segment: 'ru', hreflang: 'ru', og: 'ru_RU', store: 'ru', name: 'Русский' },
  { segment: 'sl', hreflang: 'sl', og: 'sl_SI', store: 'sl', name: 'Slovenščina' },
  { segment: 'sv', hreflang: 'sv', og: 'sv_SE', store: 'sv', name: 'Svenska' },
  { segment: 'tr', hreflang: 'tr', og: 'tr_TR', store: 'tr', name: 'Türkçe' },
  { segment: 'uk', hreflang: 'uk', og: 'uk_UA', store: 'uk', name: 'Українська' },
  { segment: 'zh-hans', hreflang: 'zh-Hans', og: 'zh_CN', store: 'zh-CN', name: '简体中文' },
  { segment: 'zh-hant', hreflang: 'zh-Hant', og: 'zh_TW', store: 'zh-TW', name: '繁體中文' },
] as const;

export type Locale = (typeof LOCALES)[number];
export type Segment = Locale['segment'];

export const DEFAULT = LOCALES[0];

/** Every language but English: the ones with a path prefix. */
export const PREFIXED = LOCALES.slice(1);

export function bySegment(segment: string | undefined): Locale {
  return LOCALES.find((l) => l.segment === segment) ?? DEFAULT;
}

/*
  The language a browser asks for, as one of ours, or English. Chinese goes
  by script, and Portuguese of Portugal reads the Brazilian strings rather
  than English.
*/
export function fromBrowser(tags: readonly string[]): Locale {
  for (const raw of tags) {
    const tag = raw.toLowerCase();
    if (tag.startsWith('zh')) {
      return bySegment(/hant|-tw|-hk|-mo/.test(tag) ? 'zh-hant' : 'zh-hans');
    }
    const primary = tag.split('-')[0];
    if (primary === 'pt') return bySegment('pt-br');
    if (primary === 'en') return DEFAULT;
    const found = LOCALES.find((l) => l.segment === primary);
    if (found) return found;
  }
  return DEFAULT;
}
