/*
  The strings of the site and its viewer at build time. `en.json` is the source; a language
  file holds what has been translated, and a key it lacks falls back to the
  English one, so a new string shows in English until the translation script
  has run.
*/
import { languages } from '@opendocument/viewer/languages';
import viewerEnglish from '@opendocument/viewer/strings/en.json';
import siteEnglish from './en.json';
import { DEFAULT, LOCALES, bySegment, type Locale } from './locales';
import { primaryFor } from '../data/links';

export { LOCALES, PREFIXED, DEFAULT, bySegment, type Locale } from './locales';

const en = { ...siteEnglish, ...viewerEnglish };
export type Strings = typeof en;
type Vars = Record<string, string | number>;

const files = import.meta.glob<Strings>('./*.json', { eager: true, import: 'default' });
const viewer = Object.fromEntries(
  await Promise.all(LOCALES.map(async ({ segment }) => [segment, await languages[segment]()] as const)),
);

export function stringsOf(locale: Locale): Strings {
  const own = { ...files[`./${locale.segment}.json`], ...viewer[locale.segment] };
  const merged: Record<string, Record<string, string>> = {};
  for (const [section, values] of Object.entries(en)) {
    merged[section] = { ...values, ...((own as any)[section] ?? {}) };
  }
  return merged as Strings;
}

export function fill(text: string, vars?: Vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole));
}

/** `t('hero.title')`, from the strings of `locale`. */
export function useT(locale: Locale) {
  const strings = stringsOf(locale) as unknown as Record<string, Record<string, string>>;
  return (key: string, vars?: Vars) => {
    const [section, name] = key.split('.');
    const text = strings[section]?.[name];
    if (text === undefined) throw new Error(`no string ${key}`);
    return fill(text, vars);
  };
}

/*
  A string's own tags, such as `<a>` or `<strong>`, given their attributes:
  `rich(text, { a: '<a href="/x" class="…">' })`. A translation keeps the
  tags and moves them with the words, and the markup stays here.
*/
export function rich(text: string, tags: Record<string, string>) {
  return text.replace(/<(\/?)(\w+)>/g, (whole, closing, name) => {
    const open = tags[name];
    if (!open) return whole;
    const element = /^<(\w+)/.exec(open)![1];
    return closing ? `</${element}>` : open;
  });
}

/** The language of a page, from the first segment of its path. */
export function localeOf(url: URL): Locale {
  return bySegment(url.pathname.split('/')[1]?.replace(/\.html$/, ''));
}

export type Page = 'home' | 'tryit';

/** The path of `page` in `locale`: `/`, `/de`, `/tryit`, `/de/tryit`. */
export function pathOf(locale: Locale, page: Page) {
  const prefix = locale === DEFAULT ? '' : `/${locale.segment}`;
  if (page === 'home') return prefix || '/';
  return `${prefix}/${page}`;
}

/** A section of the homepage, in the language of the page. */
export function anchorOf(locale: Locale, id: string) {
  return locale === DEFAULT ? `/#${id}` : `/${locale.segment}#${id}`;
}

export function alternates(page: Page, site: URL) {
  return LOCALES.map((l) => ({ locale: l, href: new URL(pathOf(l, page), site).href }));
}

/*
  What a component needs to speak the language of its page: the language,
  its strings, and the store links tagged with the page they are on, as
  `<page>-<language>`.
*/
export function pageContext(url: URL) {
  const locale = localeOf(url);
  const rest = url.pathname.split('/').filter(Boolean);
  if (locale !== DEFAULT) rest.shift();
  const page = (rest[0] ?? 'home').replace(/\.html$/, '') || 'home';
  const links = primaryFor(`${page}-${locale.segment}`, locale.store);
  return {
    locale,
    t: useT(locale),
    links,
    anchor: (id: string) => anchorOf(locale, id),
    home: pathOf(locale, 'home'),
  };
}
