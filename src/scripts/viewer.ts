/*
  A viewer for one document at a time: the demo on the homepage, and the
  full-screen page at `/tryit`. The start screen and the document take turns in
  the same place. `web/shell.ts` puts the same two parts together for `/web`, where
  every document has a view of its own.
*/
import { t } from './strings';
import { controlsOf } from './viewer/controls';
import { createDocumentView } from './viewer/document-view';
import { createPanel } from './viewer/panel';
import { createStartScreen } from './viewer/start-screen';

export interface ViewerOptions {
  /** Owns the viewer: every control is looked up inside it. */
  root: HTMLElement;
  /** Scrolled into view before a file opens, where the viewer is one section
      of a longer page. */
  scrollTarget?: Element | null;
  /** Keeps unsaved changes in this browser, and offers them after a crash. */
  autosave?: boolean;
}

export function mountViewer({ root, scrollTarget = null, autosave = false }: ViewerOptions) {
  const controls = controlsOf(root);
  const panel = createPanel(controls);

  const view = createDocumentView({
    controls,
    panel,
    autosave,
    // On the homepage a print is meant for the page, unless the document has
    // the focus.
    takesPrintKey: !scrollTarget,
    host: {
      onDocument() {},
      onDirty() {},
      onTouch() {},
      onShown() {},
      onAlert() {},
      onAsk() {},
      onPlaced: async () => {},
      isActive: () => true,
      async onClose() {
        if (!(await view.mayGo())) return;
        view.close();
        start.rest();
      },
      onFailed(message, detail = '') {
        view.close();
        if (message) start.fail(message, detail);
        else start.rest();
      },
    },
  });

  /* A touch screen has no drag and drop, so "drop a document here" describes
     an action the visitor cannot perform. */
  const canDrop = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const start = createStartScreen({
    controls,
    panel,
    title: canDrop ? t('viewer.dropHere') : t('viewer.openDocument'),
    hint: t('viewer.idleHint'),
    offersKept: autosave,
    opener: {
      async open(request) {
        if (!(await view.mayGo())) return;
        if (request.file) scrollTarget?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        void view.open(request);
      },
      restore: (kept) => void view.restore(kept),
    },
  });

  /* The full-screen page opens empty: a navigation drops the wasm heap the
     document lives in, so there is nothing to hand over. Saying so beats a
     visitor watching their document disappear. */
  for (const link of controls.all('expand')) link.title = t('viewer.expandEmpty');
}
