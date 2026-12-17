/*
  The strings of the viewer and the web app, in the browser.

  A page of the site carries its language's viewer strings in
  `#odr-strings` (see `Base.astro`), so the viewer speaks the language of the
  page. `/web` is one page for every language: it is built in English, and
  `speakBrowserLanguage` loads the strings of the browser's language and
  puts them into the markup before the viewer starts. Each language is a
  chunk of its own, which the service worker keeps with the rest of the app.
*/
import { viewer as enViewer, web as enWeb } from '../i18n/en.json';
import { fromBrowser } from '../i18n/locales';

type Section = Record<string, string>;
type Strings = { viewer: Section; web: Section };
type Vars = Record<string, string | number>;

const english: Strings = { viewer: enViewer, web: enWeb };
const current: Strings = { viewer: { ...enViewer }, web: { ...enWeb } };

function take(strings: Partial<Strings>) {
  for (const section of ['viewer', 'web'] as const) {
    Object.assign(current[section], strings[section] ?? {});
  }
}

const embedded = document.getElementById('odr-strings');
if (embedded?.textContent) {
  try {
    take(JSON.parse(embedded.textContent));
  } catch {
    // English, then
  }
}

/** `t('viewer.opening', { name })`. A value of `@key` is itself translated. */
export function t(key: string, vars?: Vars): string {
  const [section, name] = key.split('.') as [keyof Strings, string];
  const text = current[section]?.[name] ?? key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, v) => {
    if (!(v in vars)) return whole;
    const value = String(vars[v]);
    return value.startsWith('@') ? t(value.slice(1)) : value;
  });
}

/** The language of the page, for `Intl`; undefined leaves it to the browser. */
export const lang = () => document.documentElement.lang || undefined;

/** A number as the page's language writes it. */
export const num = (value: number) => value.toLocaleString(lang());

const languages = import.meta.glob<Strings>(['../i18n/*.json', '!../i18n/en.json'], {
  import: 'default',
});

/*
  Puts `/web` into the language of the browser. Markup that was built from
  a plain string is found by its English words; markup built from a string
  with values in it carries `data-t`, a JSON object of attribute (or `text`,
  or `html`) to `[key, values]`.
*/
export async function speakBrowserLanguage() {
  const locale = fromBrowser(navigator.languages?.length ? navigator.languages : [navigator.language]);
  const load = languages[`../i18n/${locale.segment}.json`];
  if (!load) return;
  let strings: Strings;
  try {
    strings = await load();
  } catch {
    return;
  }

  const swap = new Map<string, string>();
  for (const section of ['viewer', 'web'] as const) {
    for (const [key, text] of Object.entries(english[section])) {
      const own = strings[section]?.[key];
      if (own && !swap.has(text)) swap.set(text, own);
    }
  }
  take(strings);
  document.documentElement.lang = locale.hreflang;
  // The way back to the site goes to the site in the same language.
  document.querySelector('[data-web-home]')?.setAttribute('href', `/${locale.segment}`);

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    const own = swap.get(text.trim());
    if (own) node.nodeValue = text.replace(text.trim(), own);
  }
  for (const attribute of ['title', 'aria-label', 'placeholder']) {
    for (const el of document.body.querySelectorAll(`[${attribute}]`)) {
      const own = swap.get(el.getAttribute(attribute) ?? '');
      if (own) el.setAttribute(attribute, own);
    }
  }
  for (const el of document.body.querySelectorAll<HTMLElement>('[data-t]')) {
    let wanted: Record<string, [string, Vars?]>;
    try {
      wanted = JSON.parse(el.dataset.t ?? '{}');
    } catch {
      continue;
    }
    for (const [attribute, [key, vars]] of Object.entries(wanted)) {
      const text = t(key, vars);
      if (attribute === 'text') el.textContent = text;
      // The strings are the site's own, not the user's.
      else if (attribute === 'html') el.innerHTML = text;
      else el.setAttribute(attribute, text);
    }
  }
}
