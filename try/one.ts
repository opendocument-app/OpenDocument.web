/* One document at a time. */
import { browserPlatform } from '@opendocument/viewer/browser';
import { viewerPage } from '@opendocument/viewer/markup';
import { mountViewer } from '@opendocument/viewer/shell';
import { t } from '@opendocument/viewer/strings';
import { speak } from './language';

await speak();
document.body.innerHTML = viewerPage(t, { samples: '/samples' }).toString();
mountViewer({ root: document.body, platform: browserPlatform({ engineUrl: '/odr/index.js', keepsChanges: true }) });
