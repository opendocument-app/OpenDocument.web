/* `/web` is one page for every language: it is built in English, and switches to
   the language of the browser before the viewer starts. */
import { languages } from '@opendocument/viewer/languages';
import { addStrings, relabel } from '@opendocument/viewer/strings';
import englishViewer from '@opendocument/viewer/strings/en.json';
import { web as english } from '../../i18n/en.json';
import { fromBrowser } from '../../i18n/locales';

addStrings({ web: english });

const site = import.meta.glob<Record<string, string>>(['../../i18n/*.json', '!../../i18n/en.json'], { import: 'web' });

export async function speakBrowserLanguage() {
  const locale = fromBrowser(navigator.languages?.length ? navigator.languages : [navigator.language]);
  const load = site[`../../i18n/${locale.segment}.json`];
  if (!load) return;
  try {
    const [viewer, web] = await Promise.all([languages[locale.segment](), load()]);
    addStrings({ ...viewer, web });
    document.documentElement.lang = locale.hreflang;
    // The way back to the site goes to the site in the same language.
    document.querySelector('[data-web-home]')?.setAttribute('href', `/${locale.segment}`);
    relabel({ ...englishViewer, web: english }, { ...viewer, web });
  } catch {
    // English, then
  }
}
