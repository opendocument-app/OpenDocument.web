import { languages, type Language } from '@opendocument/viewer/languages';
import { addStrings } from '@opendocument/viewer/strings';

/** The language of `?lang=`, or else of the browser. */
export async function speak() {
  const asked = new URLSearchParams(location.search).get('lang') ?? navigator.language.split('-')[0];
  if (!(asked in languages)) return;
  addStrings(await languages[asked as Language]());
  document.documentElement.lang = asked;
}
