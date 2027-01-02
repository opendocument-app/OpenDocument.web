/*
  Page by page, on or off, for this kind of document from now on. The engine
  renders the open document with another layout, at the text size shown. The
  new frame goes to where the reader was: the page of a pdf, the line at
  the top of a text.
*/
import type { OpenOptions } from '@opendocument/odr-core';
import { num, t } from '../common/strings';
import { keepFocus } from '../common/controls';
import { keepPaged, pagedLayout } from './paged-layout';
import type { Session } from './session';
import type { DocumentContext } from './context';

/** The pages of a text are laid out a moment after a turn. */
const LAYOUT_MS = 600;

export interface PagingHost {
  textScale(): number | null;
  /** Shows the document again, which has another engine and layout now. */
  remount(html: string): void;
}

export function createPaging({ controls: { need, all }, frame, session, alert, paint: repaint, platform }: DocumentContext, host: PagingHost) {
  const toggleBtn = need<HTMLButtonElement>('paged');
  const bar = need('page-turn');
  const stepBtns = all<HTMLButtonElement>('page-step');
  const number = need('page-number');
  /** A second press waits for the first to finish. */
  let switching = false;
  let recountTimer: number | undefined;

  /* A new layout is a new render, which would drop an edit, so it waits for
     the pen to go up and for the changes to be saved. */
  const mayTurn = ({ page, changes }: Session) => !page.modeOn && !changes.dirty;

  function paint(now: Session) {
    const { kind, page, paged } = now;
    toggleBtn.hidden = !kind.paged || page.modeOn;
    toggleBtn.disabled = switching || !mayTurn(now);
    toggleBtn.ariaPressed = String(paged);
    bar.hidden = !paged;
    if (!paged) return;
    const count = Math.max(page.count, page.index + 1);
    number.textContent = `${num(page.index + 1)} / ${num(count)}`;
    number.ariaLabel = t('viewer.pageOf', { page: num(page.index + 1), count: num(count) });
    for (const b of stepBtns) {
      const to = page.index + Number(b.dataset.viewerPageStep);
      b.disabled = to < 0 || to >= count;
    }
  }

  async function toggle() {
    const now = session();
    if (!now.opened || !now.kind.paged || switching || !mayTurn(now)) return;
    switching = true;
    repaint();
    try {
      await reopen(now, !now.paged);
    } finally {
      switching = false;
      repaint();
    }
  }

  /** Renders the document again, with `options` from now on. Not over a change. */
  async function renderWith(options: OpenOptions) {
    const now = session();
    Object.assign(now.opened!.options, options);
    await reopen(now, now.paged, ({ changes }) => !changes.dirty);
  }

  async function reopen(now: Session, on: boolean, may = mayTurn) {
    const opened = now.opened!;
    const { latest } = opened;
    const isStill = () => session() === now && may(now) && opened.latest === latest;
    const odr = await platform.loadEngine();
    const layout = (paged: boolean) => ({
      ...opened.options,
      ...(paged && pagedLayout(odr)),
      textScale: host.textScale() ?? undefined,
    });
    /* The engine does not have the marks of a pdf that were saved, only the
       file does, so that one opens again. */
    const isBehind = now.can.mark && latest !== opened.base;
    let engine = opened.engine;
    let html: string;
    try {
      if (isBehind) {
        engine = await odr.open(latest!, layout(on));
        if (await engine.isPasswordEncrypted()) await engine.decrypt(opened.password ?? '');
      } else await engine.configure(layout(on));
      ({ html } = await engine.render(0));
    } catch (e) {
      if (engine !== opened.engine) engine.close();
      if (session() !== now) return;
      console.warn(e);
      alert.show({ message: t('viewer.couldNotOpen', { name: now.name }) });
      return;
    }
    const position = await frame.ask('getPosition').catch(() => null);
    if (!isStill()) {
      // Something was changed meanwhile, in the page with the layout before.
      if (isBehind) engine.close();
      else if (session() === now) await engine.configure(layout(now.paged));
      return;
    }
    if (isBehind) {
      opened.engine.close();
      Object.assign(opened, { engine, base: latest });
      now.changes.startAnew();
    }
    if (on !== now.paged) keepPaged(now.kind.paged!, on);
    now.paged = on;
    Object.assign(now.page, { index: 0, count: 0, canUndo: false, canRedo: false, tool: null, drawing: null });
    now.next = { edit: now.page.modeOn && now.can.edit, position, entry: null };
    if (now.can.edit) now.page.modeOn = false;
    host.remount(html);
  }

  /* A text document has more pages as the pagination lays them out. */
  function recount() {
    window.clearTimeout(recountTimer);
    const now = session();
    if (!now.paged || now.kind.paged !== 'text') return;
    recountTimer = window.setTimeout(async () => {
      const count = await frame.ask('getPageCount').catch(() => 0);
      if (session() !== now || !count || count === now.page.count) return;
      now.page.count = count;
      repaint();
    }, LAYOUT_MS);
  }

  toggleBtn.addEventListener('click', () => void toggle());
  // The focus stays in the document, for its keys to turn on.
  keepFocus(...stepBtns);
  for (const b of stepBtns) {
    b.addEventListener('click', () => frame.call('setPage', session().page.index + Number(b.dataset.viewerPageStep)));
  }

  return { paint, recount, renderWith };
}
