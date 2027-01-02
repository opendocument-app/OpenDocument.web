/*
  The strings of the viewer, in the browser. They are English until the app adds
  those of another language: `languages.ts` has the viewer's own. An app can add
  sections of its own, and read them with the same `t`. A page that is built in
  its language carries the strings in `#odr-strings`.
*/
import english from '../strings/en.json';

export type Strings = Record<string, Record<string, string>>;
export type Vars = Record<string, string | number>;

const current: Strings = {};

/** A string that is missing stays as it was. */
export function addStrings(strings: Partial<Strings>) {
  for (const [section, own] of Object.entries(strings)) current[section] = { ...current[section], ...own };
}
addStrings(english);

const embedded = document.getElementById('odr-strings');
if (embedded?.textContent) {
  try {
    addStrings(JSON.parse(embedded.textContent));
  } catch {
    // English, then
  }
}

/** `t('viewer.opening', { name })`. A value of `@key` is itself translated. */
export function t(key: string, vars?: Vars): string {
  const [section, name] = key.split('.');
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
