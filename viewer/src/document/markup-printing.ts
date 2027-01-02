/*
  Prints a document as markup of its own, for an app whose web view prints no
  frame: every part laid out, in light colours, of a workbook the sheet shown.
*/
import type { HtmlConfig } from '@opendocument/odr-core';
import { t } from '../common/strings';
import type { EngineDocument, Types } from './engine';
import type { DocumentContext } from './context';
import type { Platform } from './host';
import { pagedLayout } from './paged-layout';
import type { createSaving } from './saving';
import type { OpenedDocument, Session } from './session';

export type MarkupPrintingHost = Pick<ReturnType<typeof createSaving>, 'alone' | 'bringUp'> & {
  renderAgain(): Promise<void>;
};

export function createMarkupPrinting(
  { frame, session, alert, paint, platform: { loadEngine } }: DocumentContext,
  print: NonNullable<Platform['print']>,
  host: MarkupPrintingHost,
) {
  let running = false;

  async function markup(now: Session, opened: OpenedDocument) {
    const odr = await loadEngine();
    if (!now.can.mark) {
      if (now.can.edit) await host.bringUp(now, opened);
      try {
        // View 0 is the whole document, the ones after it its sheets.
        const views = now.page.sheet ? await opened.engine.listViews() : [];
        const at = views.findIndex((view, i) => i > 0 && view.name === now.sheetNames[now.page.index]);
        return await render(odr, opened.engine, opened.options, Math.max(0, at));
      } finally {
        await opened.engine.configure({ ...opened.options, ...(now.paged && pagedLayout(odr)) });
        if (now.dropped) await host.renderAgain();
      }
    }
    // The marks are in the page or in the file, and never in the engine.
    const marks = now.changes.dirty ? await frame.ask('annotation.getAnnotations') : null;
    if (now.changes.dirty && !marks) throw new Error(t('viewer.marksUnreadable'));
    const bytes = marks ? await opened.engine.annotate(marks) : opened.latest!;
    const copy = await odr.open(bytes, { name: now.name });
    try {
      if (await copy.isPasswordEncrypted()) await copy.decrypt(opened.password ?? '');
      return await render(odr, copy, opened.options, 0);
    } finally {
      copy.close();
    }
  }

  return {
    async start() {
      const now = session();
      const { opened, name, can, page } = now;
      if (!opened || !page.ready || running) return;
      if (!can.print) return alert.warn(t('viewer.printRefused'));
      alert.clear();
      running = true;
      paint();
      const failure = await print(name, () => host.alone(() => markup(now, opened))).catch((e) => String(e?.message ?? e));
      running = false;
      if (session() === now && failure) alert.show({ message: failure });
      paint();
    },
    done() {},
    isRunning: () => running,
  };
}

async function render(odr: Types, engine: EngineDocument, shown: HtmlConfig, view: number) {
  const { spreadsheetCellLimit, spreadsheetLimit } = shown;
  await engine.configure({
    lazyLayout: false,
    editable: false,
    textDocumentMargin: true,
    ...(spreadsheetCellLimit !== undefined && { spreadsheetCellLimit }),
    ...(spreadsheetLimit !== undefined && { spreadsheetLimit }),
    colorScheme: odr.enums.HtmlColorScheme.light,
  });
  return withoutScripts((await engine.render(view)).html);
}

/* They are the editor, and everything is laid out already. */
function withoutScripts(html: string) {
  const page = new DOMParser().parseFromString(html, 'text/html');
  for (const script of page.querySelectorAll('script')) script.remove();
  return `<!doctype html>\n${page.documentElement.outerHTML}`;
}
