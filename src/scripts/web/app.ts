/*
  What makes `/web` an app, around the viewer that `/tryit` also uses: the
  title of the window, the recent files, the files that the operating system
  opens with the app, the shortcuts, the install button, the service worker,
  and the notice of a new version.
*/
import { type Shell } from '@opendocument/viewer/shell';
import { blankRequest, fileRequest, type Place } from '@opendocument/viewer/document';
import { find } from './find';
import { keepHomeOutside, offerInstall } from './install';
import { startRecent } from './recent-files';
import { startWorker } from './updates';

/*
  The page starts the app before it mounts the viewers, because they report to
  `shown` and `opened`. `attach` then connects the parts that open files.
*/
export function startWebApp() {
  keepHomeOutside();
  offerInstall();
  let mounted: Shell | null = null;
  if (import.meta.env.PROD) void startWorker(() => mounted);
  const recent = startRecent();

  return {
    /** The title is what the window of the installed app shows. */
    shown(name: string | null) {
      document.title = name ? `${name} — OpenDocument Reader` : APP_TITLE;
    },
    // In a browser, a place is a handle.
    opened: (place: Place) => void recent.add(place as FileSystemFileHandle),
    attach(shell: Shell) {
      mounted = shell;
      recent.attach(shell);
      takeLaunchedFiles(shell);
      takeShortcut(shell);
    },
  };
}

const APP_TITLE = 'OpenDocument Reader';

/*
  A file that the user opens with the app ("Open with", a double click) comes
  in through the launch queue, as a handle. The shell gets the handle too, so
  a save writes back to that file. Only Chromium on a computer has the queue.
*/
function takeLaunchedFiles(shell: Shell) {
  const queue = (window as any).launchQueue;
  queue?.setConsumer(async (params: any) => {
    for (const handle of params.files ?? []) {
      if (handle.kind === 'file') await shell.open(fileRequest(await handle.getFile(), handle));
    }
  });
}

/*
  The shortcuts of the manifest (the menu of the app icon) open `/web?new=odt`
  and the like. The page removes the query, so a reload does not make a second
  document.
*/
function takeShortcut(shell: Shell) {
  const ext = new URLSearchParams(window.location.search).get('new');
  if (!ext) return;
  history.replaceState(null, '', window.location.pathname);
  // Only what the start screen offers, whatever the link says.
  if (find(`[data-viewer-blank="${CSS.escape(ext)}"]`)) void shell.open(blankRequest(ext));
}
