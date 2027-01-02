/*
  The frame prints itself; see the bridge. What was edited and not saved is in
  the frame, so it is printed too.
*/
import { t } from '../common/strings';
import type { DocumentFrame } from '../page/frame';
import type { ViewContext } from './view-context';

export function createPrinting({ frame, session, alert, paint }: ViewContext & { frame: DocumentFrame }) {
  /** The frame gets ready to print, or its dialog is open. The title of the
      page waits here, and the one that took its place. */
  let running: { title: string; ours: string } | null = null;

  function done() {
    // Another document that came to the front meanwhile has its own.
    if (running && document.title === running.ours) document.title = running.title;
    running = null;
  }

  return {
    start() {
      const { name, can, page } = session();
      if (!page.ready || running) return;
      if (!can.print) return alert.warn(t('viewer.printRefused'));
      // A browser names a print, and the pdf it saves one as, after the page.
      running = { title: document.title, ours: name.replace(/\.[^.]+$/, '') || name };
      document.title = running.ours;
      paint();
      frame.print();
    },
    done,
    isRunning: () => running !== null,
  };
}
