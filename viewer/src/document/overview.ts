/*
  The overview shows the pages, slides or sheets as they are with the edits so
  far, and changes them. `part-list.ts` is the list; this is what it lists and
  what a change does. The pictures come from a second decode of the file, so
  the frame of the document has nothing to do with them.
*/
import type { View } from '@opendocument/odr-core';
import { num, t } from '../common/strings';
import { keepFocus } from '../common/controls';
import type { EngineDocument } from './engine';
import { createPartList, PICTURE_WIDTH, type Change, type Part } from '../tools/part-list';
import { canChangeSheets, type Kind } from '../tools/shown';
import type { Session } from './session';
import type { DocumentContext } from './context';

type PartKind = NonNullable<Kind['part']>;

const WORDS: Record<PartKind, { title: string; options: string; acts: Record<Change, string | null> }> = {
  page: {
    title: 'viewer.pages',
    options: 'viewer.pageOptions',
    acts: { turn: 'viewer.turnPage', new: 'viewer.blankPage', up: 'viewer.movePageUp', down: 'viewer.movePageDown', delete: 'viewer.deletePage' },
  },
  slide: {
    title: 'viewer.slides',
    options: 'viewer.slideOptions',
    acts: { turn: null, new: 'viewer.newSlide', up: 'viewer.moveSlideUp', down: 'viewer.moveSlideDown', delete: 'viewer.deleteSlide' },
  },
  sheet: {
    title: 'viewer.sheets',
    options: 'viewer.sheetMenu',
    acts: { turn: null, new: 'viewer.newSheet', up: 'viewer.moveSheetLeft', down: 'viewer.moveSheetRight', delete: 'viewer.deleteSheet' },
  },
};

/** The overview paints again once the typing pauses. */
const PAUSE = 400;

export interface OverviewHost {
  /** Every change of the document since it was opened. */
  changes(): Promise<string[]>;
  /** The layout a new slide starts from. */
  slideLayout(): number;
}

export type Overview = ReturnType<typeof createOverview>;

export function createOverview(context: DocumentContext, host: OverviewHost) {
  const { controls, frame, session, alert, signal } = context;
  const openBtns = controls.all<HTMLButtonElement>('overview-open');
  const strip = controls.need('overview-strip');
  const line = controls.need('overview-line');
  const title = controls.need('overview-title');
  const history = controls.need('overview-history');
  const acts = controls.all<HTMLButtonElement>('part');

  /** The second decode, and its parts. */
  let pictures: { engine: EngineDocument; views: View[] } | null = null;
  /** What the parts shown have their pictures from. */
  let painted: unknown = null;
  /** The part picked in an overview that covers the document. */
  let picked: number | null = null;
  /** Grows with each paint, so that one that is overtaken stops. */
  let turn = 0;
  let timer: number | undefined;

  const list = createPartList(controls, signal, {
    label(i) {
      const { part } = session().kind;
      return part ? t(part === 'page' ? 'viewer.pageNumber' : 'viewer.slideNumber', { page: num(i + 1) }) : '';
    },
    picture: async (i) => {
      const view = pictures?.views[i];
      return view ? pictureMarkup((await pictures!.engine.render(view.index)).html) : '';
    },
    go,
    change: (what, i) => frame.inTurn(() => change(what, i)),
    move: (from, to) => frame.inTurn(async () => move(from, to)),
    opened(on) {
      picked = null;
      for (const b of openBtns) b.ariaExpanded = String(on);
      if (on) return void refresh();
      // Also the decode that is still under way.
      turn++;
      dropPictures();
    },
  });

  /** Whether the parts can be changed now. */
  function changeable(now: Session) {
    const { can, kind, page } = now;
    if (!page.modeOn) return false;
    if (kind.part === 'page') return can.arrange;
    if (kind.part === 'slide') return can.edit && page.slideLayouts.length > 0;
    return kind.part === 'sheet' && canChangeSheets(now);
  }

  function paint(now: Session) {
    const { can, kind: { part }, page } = now;
    const inStrip = page.modeOn && (part === 'slide' || (part === 'page' && can.arrange));
    strip.hidden = !inStrip;
    line.style.display = inStrip ? '' : 'none';
    for (const b of openBtns) {
      if (part) b.title = b.ariaLabel = t(WORDS[part].title);
      if (strip.contains(b)) continue;
      b.hidden = part === null || inStrip || (part === 'sheet' && now.sheetNames.length < 2);
      // A wide window has the tabs of a workbook.
      b.classList.toggle('sm:hidden', part === 'sheet');
    }
    const on = changeable(now);
    history.hidden = !on;
    list.setChangeable(on);
  }

  function dropPictures() {
    pictures?.engine.close();
    pictures = null;
  }

  async function takePictures({ opened }: Session, logs: string[]) {
    if (!opened) return;
    const mine = turn;
    const { base, blank, password } = opened;
    const odr = await context.platform.loadEngine();
    const isWanted = () => mine === turn && session().opened === opened && list.isOpen();
    if (!isWanted()) return;
    const { hostOrigin, pageLayout, textScale, ...options } = opened.options;
    Object.assign(options, {
      editable: false,
      lazyLayout: false,
      fragment: true,
      pageBorders: false,
      viewportWidth: PICTURE_WIDTH,
    });
    const engine = await (base ? odr.open(base, options) : odr.create(blank!, options));
    try {
      if (await engine.isPasswordEncrypted()) await engine.decrypt(password ?? '');
      for (const log of logs) await engine.editFitting(log);
      const views = (await engine.listViews()).slice(1);
      if (!isWanted()) return engine.close();
      dropPictures();
      pictures = { engine, views };
    } catch (e) {
      engine.close();
      throw e;
    }
  }

  const sheetParts = ({ sheetNames }: Session): Part[] =>
    sheetNames.map((name, i) => ({ key: `${i}`, name, picture: null, width: 1, height: 1, turn: 0, own: true }));

  const sizeOf = (view: View | undefined, height: number) => ({
    width: view?.pageSize?.width || 3,
    height: view?.pageSize?.height || height,
  });

  async function slideParts(now: Session): Promise<Part[]> {
    await host.changes().then((logs) => takePictures(now, logs)).catch((e) => console.warn(e));
    const slides = await frame.ask('getPages').catch(() => []);
    return slides.map(({ id, width, height }, i) => ({
      key: `${id ?? i}`,
      picture: i,
      ...(width && height ? { width, height } : sizeOf(pictures?.views[i], 2)),
      turn: 0,
      own: true,
    }));
  }

  async function pageParts(now: Session): Promise<Part[]> {
    if (!pictures) await takePictures(now, []).catch((e) => console.warn(e));
    const views = pictures?.views ?? [];
    const pages: { page?: number; rotate?: number }[] = now.can.mark
      ? await frame.ask('annotation.getPages').catch(() => [])
      : views.map((_, page) => ({ page }));
    let blanks = 0;
    // A blank page has the size of the one before it.
    let size = sizeOf(views[0], 4);
    return pages.map(({ page, rotate = 0 }) => {
      if (page !== undefined) size = sizeOf(views[page], 4);
      return {
        key: page === undefined ? `blank${blanks++}` : `${page}`,
        picture: page ?? null,
        ...size,
        turn: rotate,
        own: page !== undefined,
      };
    });
  }

  /** Lists the parts as they are now. */
  async function refresh() {
    window.clearTimeout(timer);
    const now = session();
    const { part } = now.kind;
    if (!part || !list.isOpen()) return;
    const mine = ++turn;
    const words = WORDS[part];
    title.textContent = t(words.title);
    for (const b of acts) {
      const key = words.acts[b.dataset.viewerPart as Change];
      b.hidden = key === null;
      if (key) b.querySelector('span')!.textContent = t(key);
    }
    const parts = await { sheet: async () => sheetParts(now), slide: () => slideParts(now), page: () => pageParts(now) }[part]();
    if (mine !== turn || session() !== now) return;
    list.setOptions(t(words.options));
    list.update(parts, pictures !== painted);
    painted = pictures;
    // A delete or an undo can take the last ones away.
    if (picked !== null) picked = Math.max(0, Math.min(picked, parts.length - 1));
    list.setCurrent(picked ?? Math.min(now.page.index, parts.length - 1));
  }

  function refreshSoon() {
    if (!list.isOpen()) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void refresh(), PAUSE);
  }

  function go(i: number) {
    const now = session();
    // Over the document, a part is picked first where it can be changed.
    const picks = changeable(now) && i !== (picked ?? now.page.index);
    picked = list.covers() ? i : null;
    frame.call('setPage', i);
    list.setCurrent(i, false);
    if (list.covers() && !picks) {
      list.close(false);
      frame.focus();
    }
  }

  /* One part, one undo. */
  async function change(what: Change, at: number) {
    if (what === 'up' || what === 'down') return move(at, what === 'up' ? at - 1 : at + 1);
    if (what === 'new') {
      insertAt(at + 1);
      return follow(at + 1);
    }
    if (what === 'turn') {
      frame.call('annotation.rotatePage', at);
      return follow(at);
    }
    await remove(at);
    if (picked !== null) picked = at;
    void refresh();
  }

  function insertAt(index: number) {
    const { part } = session().kind;
    if (part === 'page') frame.call('annotation.insertPage', index);
    else if (part === 'slide') frame.call('editing.insertSlide', { layout: host.slideLayout(), index });
    else frame.call('editing.insertSheet', { index });
  }

  async function remove(at: number) {
    const { part } = session().kind;
    if (part === 'slide') frame.call('editing.removeSlide', { page: at });
    else if (part === 'sheet') frame.call('editing.removeSheet', { sheet: at });
    else if (await frame.ask('annotation.removePage', at)) {
      // Which one went is not always plain to see.
      alert.warn(t('viewer.pageDeleted', { page: num(at + 1) }));
    }
  }

  function move(from: number, to: number) {
    const { part } = session().kind;
    if (part === 'page') frame.call('annotation.movePage', from, to);
    else if (part === 'slide') frame.call('editing.moveSlide', { page: from, index: to });
    else frame.call('editing.moveSheet', { sheet: from, index: to });
    follow(to);
  }

  function follow(to: number) {
    frame.call('setPage', to);
    session().page.index = to;
    if (picked !== null) picked = to;
    void refresh();
  }

  keepFocus(...openBtns);
  for (const b of openBtns) {
    b.addEventListener('click', () => {
      if (list.isOpen()) list.close();
      else if (session().kind.part) list.open(b);
    });
  }

  return {
    paint,
    refresh,
    refreshSoon,
    /** The page turned to another part. */
    showCurrent: () => list.setCurrent(picked ?? session().page.index),
    /** The file opened anew, so the pictures are of an old one. */
    dropPictures,
    hideMenu: list.hideMenu,
    close() {
      window.clearTimeout(timer);
      list.close(false);
    },
    stop: list.stop,
  };
}

/* A page alone, in the size of a picture. Its frame runs no script. */
const pictureMarkup = (html: string) =>
  `<!doctype html><style>html,body{margin:0;overflow:hidden}</style>${html.replace(/<script[\s\S]*?<\/script>/g, '')}`;
