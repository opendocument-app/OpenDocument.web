/* Several documents, in tabs or side by side. */
import { browserPlatform } from '@opendocument/viewer/browser';
import { shellPage } from '@opendocument/viewer/markup';
import { startShell } from '@opendocument/viewer/shell';
import { t } from '@opendocument/viewer/strings';
import { speak } from './language';

await speak();
document.body.innerHTML = shellPage(t).toString();
const { title } = document;
startShell({
  stage: document.querySelector<HTMLElement>('[data-shell]')!,
  platform: browserPlatform({ engineUrl: '/odr/index.js', saveInPlace: true, keepsChanges: true }),
  shown: (name) => void (document.title = name ?? title),
  opened() {},
});
