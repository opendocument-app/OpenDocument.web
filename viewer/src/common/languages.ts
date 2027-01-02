/* The strings of the viewer in every language, each loaded when it is asked for. */
import type { Strings } from './strings';

const only = (loaded: Promise<{ default: Strings }>) => loaded.then((m) => m.default);

export const languages = {
  ca: () => only(import('../strings/ca.json')),
  cs: () => only(import('../strings/cs.json')),
  da: () => only(import('../strings/da.json')),
  de: () => only(import('../strings/de.json')),
  el: () => only(import('../strings/el.json')),
  en: () => only(import('../strings/en.json')),
  es: () => only(import('../strings/es.json')),
  et: () => only(import('../strings/et.json')),
  fi: () => only(import('../strings/fi.json')),
  fr: () => only(import('../strings/fr.json')),
  ga: () => only(import('../strings/ga.json')),
  hi: () => only(import('../strings/hi.json')),
  hu: () => only(import('../strings/hu.json')),
  id: () => only(import('../strings/id.json')),
  it: () => only(import('../strings/it.json')),
  ja: () => only(import('../strings/ja.json')),
  ko: () => only(import('../strings/ko.json')),
  nl: () => only(import('../strings/nl.json')),
  pl: () => only(import('../strings/pl.json')),
  'pt-br': () => only(import('../strings/pt-br.json')),
  ro: () => only(import('../strings/ro.json')),
  ru: () => only(import('../strings/ru.json')),
  sl: () => only(import('../strings/sl.json')),
  sv: () => only(import('../strings/sv.json')),
  tr: () => only(import('../strings/tr.json')),
  uk: () => only(import('../strings/uk.json')),
  'zh-hans': () => only(import('../strings/zh-hans.json')),
  'zh-hant': () => only(import('../strings/zh-hant.json')),
} satisfies Record<string, () => Promise<Strings>>;

export type Language = keyof typeof languages;
