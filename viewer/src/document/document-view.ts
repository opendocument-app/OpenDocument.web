/*
  One open document: its bar, its tools and its frame. The frame runs the
  renderer's own scripts, and the engine - the wasm - stays here, holding the
  document that an edit is applied to and a save is read from.

  Everything about the document is in its `Session`. A control tells the page
  what to do; the page reports what it did, the session takes that down, and
  `paint` shows the session on every control.
*/
import type { View } from '@opendocument/odr-core';
import type { EditingCapabilities, PageCapabilities, ReadingPosition } from '@opendocument/odr-core/page';
import { t } from '../common/strings';
import { createAlert, type Action } from '../tools/alert';
import { createBar } from './bar';
import { createCheckpointing, type HeldCheckpoint } from './checkpointing';
import type { DocumentContext } from './context';
import { typeInfo } from './engine';
import type { Answer, Checkpoint, Origin, Place, Platform } from './host';
import type { Controls } from '../common/controls';
import { createEditStrip } from '../tools/edit-strip';
import { createFrame } from '../page/frame';
import { openLink } from '../tools/links';
import type { OpenRequest } from './open-request';
import { createOpening } from './opening';
import { createOverview } from './overview';
import { createPaging } from './paging';
import type { Panel } from './panel';
import { createMarkupPrinting } from './markup-printing';
import { createPrinting } from '../tools/printing';
import { createReading } from '../tools/reading';
import { refusalOf } from '../tools/refusals';
import { createSaving } from './saving';
import { createSearch } from '../tools/search';
import { newSession, type Session } from './session';
import { createSheetNotes } from '../tools/sheet-notes';
import { createSheetTabs } from '../tools/sheet-tabs';
import { createSlideShow } from '../tools/slide-show';
import { createTextSize } from '../tools/text-size';
import { createZoom } from '../tools/zoom';

/** What a view tells the page around it. */
export interface DocumentHost {
  /** The document that shows, or null when it goes. `place` is the file that
      a save writes to, if there is one. */
  onDocument(about: { name: string; place: Place | null } | null): void;
  onDirty(dirty: boolean): void;
  /** The user did something in it. */
  onTouch(): void;
  /** The user wants it closed. */
  onClose(): void;
  /** It did not open. Without a message, the user gave up. */
  onFailed(message?: string, detail?: string): void;
  /** The document is on the screen, or went from it. */
  onShown(): void;
  /** False for a document beside or behind the one in use. */
  isActive(): boolean;
  /** It is about to save to that file. */
  onPlaced(place: Place): Promise<void>;
  /** It asks about its changes, in its bar. */
  onAsk(): void;
  /** It says something while its bar does not show. */
  onAlert(message: string): void;
  /** Ctrl+Tab in the document, and back with Shift. */
  onNext?(step: 1 | -1): void;
}

/** What a menu of the app does with the document. */
export type Command =
  | 'save'
  | 'save-as'
  | 'print'
  | 'find'
  | 'find-next'
  | 'find-previous'
  | 'edit-mode'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-fit'
  | 'text-larger'
  | 'text-smaller';

export interface DocumentViewOptions {
  controls: Controls;
  panel: Panel;
  host: DocumentHost;
  platform: Platform;
  /** A print of the page is meant for the document. */
  takesPrintKey?: boolean;
}

export interface DocumentView {
  open(request: OpenRequest): Promise<void>;
  restore(kept: Checkpoint): Promise<void>;
  /** Whether the document may go: it has no changes, or the user saved them or
      let them go. A new question takes the place of one without an answer. */
  mayGo(): Promise<boolean>;
  close(): void;
  /** Says it over the document. False where a question is there already. */
  warn(message: string): boolean;
  /** The file of the document, and the checkpoint it came from. */
  state(): { place: Place | null; origin: Origin | null; kept: string | null };
  /** The file was opened again: loads what changed in it since. */
  lookAgain(request: OpenRequest): Promise<void>;
  /** Another document takes its file: a save asks for another place. */
  detach(): void;
  /** Does nothing where the document does not take it. */
  run(command: Command): void;
  focus(): void;
  position(): Promise<ReadingPosition | null>;
  /** Shows the document as `Platform.display` says now. False where it has
      changes: it stays as it is. */
  reload(): Promise<boolean>;
  /** Keeps the changes as that checkpoint, for another window to restore. Null
      where there are none, and false where they cannot be kept. */
  keepAs(id: string): Promise<boolean | null>;
  /** Keeps the changes now, as the window goes to the back. */
  keep(): void;
  /** The document goes out of sight. */
  leave(): void;
  dispose(): void;
}

const NO_EDITING: Pick<EditingCapabilities, 'gestures' | 'formats'> = { gestures: [], formats: [] };

export function createDocumentView(options: DocumentViewOptions): DocumentView {
  const { controls, panel, host, platform, takesPrintKey = false } = options;
  /** Ends what listens outside of the root, for a view that goes. */
  const life = new AbortController();
  const { signal } = life;
  const result = controls.need('result');
  /** Everything about the open document that is outside of `result`. */
  const openOnly = controls.all('open');
  const { isActive } = host;

  let current = newSession();
  const session = () => current;
  const frame = createFrame(controls.need('frame-host'), signal, (log) => {
    current.changes.takeLog(log);
    paint();
  });
  const alert = createAlert(controls, ({ message, tone, topic }) => {
    // Its bar does not show now. The question of a close brings it up itself.
    if (tone !== 'warn' && topic !== 'unsaved' && !isActive()) host.onAlert(message);
  });
  const context: DocumentContext = { controls, frame, session, alert, paint, isActive, signal, platform };

  const notes = createSheetNotes(controls);
  const zoom = createZoom(controls, frame);
  const search = createSearch(controls, frame);
  const textSize = createTextSize(controls, frame, signal);
  const reading = createReading(controls, frame, {
    onVoices: paint,
    onFailed: () => alert.warn(t('viewer.voiceFailed')),
  }, signal);
  const slideShow = createSlideShow(controls, frame, {
    // The slide the edits act on, which need not be the top one in view.
    startSlide: async () => (current.page.modeOn ? frame.ask('editing.currentSlide') : null),
    onStart: () => reading.stop(),
  }, signal);

  const strip = createEditStrip(context);
  const sheetTabs = createSheetTabs(context);

  const saving = createSaving(context, {
    async onPlaced(place) {
      host.onDocument({ name: current.name, place });
      await host.onPlaced(place);
    },
    onSaved: () => checkpoints.forget(),
    onFileChanged: () => opening.detach(),
    onChanged: () => checkpoints.changed(),
    renderAgain,
    showUncomputed: notes.showUncomputed,
    showDropped,
  });
  const saveCopy = () => void saving.saveCopy();
  const checkpoints = createCheckpointing(context, saveCopy);
  const overview = createOverview(context, {
    changes: () => checkpoints.changesOf(current),
    slideLayout: strip.slideLayout,
  });
  const paging = createPaging(context, {
    textScale: textSize.scale,
    remount(html) {
      overview.dropPictures();
      reading.stop();
      mount(html);
    },
  });
  const opening = createOpening(context, panel, {
    begin,
    showPanel: () => showDocument(false),
    show,
    onFailed: (failure) => host.onFailed(failure?.message, failure?.detail),
    mayGo,
    holdStill,
    saveCopy,
  });
  const printing = platform.print
    ? createMarkupPrinting(context, platform.print, { ...saving, renderAgain })
    : createPrinting(context);
  const bar = createBar(context, {
    state: () => ({
      hasVoices: reading.hasVoices(),
      hasTextSize: textSize.scale() !== null,
      isPrinting: printing.isRunning(),
    }),
    toggleMode: () => setMode(!current.page.modeOn),
    save: () => void saving.save(),
    print: () => void printing.start(),
    up: opening.up,
    close: host.onClose,
  });

  /** The page in the frame reported in, and hears calls. */
  let heard = false;
  let saidDirty = false;
  function paint() {
    const { dirty } = current.changes;
    if (dirty !== saidDirty) host.onDirty((saidDirty = dirty));
    for (const part of [bar, paging, strip, sheetTabs, overview]) part.paint(current);
    zoom.makeRoom(current.paged);
    // Last: it measures what the others show.
    strip.layOut();
  }

  /** Swaps the panel for the document, and back. */
  function showDocument(on: boolean) {
    panel.setVisible(!on);
    result.hidden = !on;
    for (const el of openOnly) el.hidden = !on;
    host.onShown();
  }

  function mount(html: string) {
    heard = false;
    frame.mount(html);
    // The old frame's print went with it.
    printing.done();
    paint();
  }

  function begin(next: Session, kept?: HeldCheckpoint) {
    close();
    current = next;
    checkpoints.begin(kept);
  }

  function show(html: string, [whole, ...parts]: View[]) {
    const { kind, name, place } = current;
    if (kind.part === 'sheet') {
      current.sheetNames = parts.map((view) => view.name);
      notes.keepSheets(current.sheetNames);
    }
    notes.showCut(whole?.sheetCut);
    showDocument(true);
    mount(html);
    host.onDocument({ name, place });
  }

  /** `leaves`: the page goes, not the document, so its checkpoint stays. */
  function close(leaves = false) {
    const gone = current;
    // One that did not get to the screen is still there to restore.
    checkpoints.end(leaves || gone.restoring);
    reading.stop();
    search.close();
    overview.close();
    current = newSession();
    // A prompt that waits for a password belongs to the document that goes.
    panel.dropPassword();
    slideShow.show(false);
    printing.done();
    closePopups();
    textSize.show(null);
    strip.reset();
    zoom.hide();
    notes.clear();
    alert.clear();
    frame.unmount();
    gone.opened?.engine.close();
    paint();
    host.onDocument(null);
  }

  function closePopups() {
    strip.closePopups();
    textSize.close();
    sheetTabs.menu.close();
    overview.hideMenu();
  }

  /** Also of a cell that is open, which the page did not report yet. */
  const hasChanges = async ({ changes, page, can }: Session) =>
    changes.dirty || (page.modeOn && can.edit && (await frame.hasEdits()));

  async function mayGo() {
    const now = current;
    const changed = await hasChanges(now);
    if (current !== now) return false;
    if (!changed) return true;
    if (platform.askToSave) host.onAsk();
    const answer = await (platform.askToSave?.(now.name) ?? askToSave());
    if (answer === 'cancel' || current !== now) return false;
    if (answer === 'discard') return true;
    // What was typed while the file was written, or a formula half typed, stays.
    return (await saving.save()) && current === now && !(await hasChanges(now));
  }

  function askToSave() {
    return new Promise<Answer>((resolve) => {
      const answer = (label: string, value: Answer): Action => [
        t(label),
        () => {
          resolve(value);
          alert.clearTopic('unsaved');
        },
      ];
      alert.show({
        message: t('viewer.unsavedWarning'),
        tone: 'warn',
        topic: 'unsaved',
        actions: [answer('viewer.save', 'save'), answer('viewer.discard', 'discard'), answer('viewer.cancel', 'cancel')],
        // Another message took its place, or the document went out of sight.
        onGone: () => resolve('cancel'),
      });
      host.onAsk();
    });
  }

  function showDropped() {
    if (current.dropped) alert.show({ message: t('viewer.editsDropped') });
    current.dropped = false;
  }

  /*
    The pen. For a document it asks the page to turn its editing mode on, and
    the page's own answer - `editModeChange` - is what flips the button. For a
    pdf it only opens the strip of marking tools, and closing the strip disarms
    whatever tool is armed. The annotator has no mode to report, so the button
    flips here.
  */
  function setMode(on: boolean) {
    const { can, page } = current;
    alert.clear();
    if (can.mark) {
      page.modeOn = on;
      if (!on) strip.disarm();
      paint();
    } else if (can.edit) {
      // A page that still loads would miss the call.
      if (!heard) return void (current.next.edit = on);
      frame.call(on ? 'editing.enable' : 'editing.disable');
      // A sheet computes its formula cells in the page. The module loads now,
      // so that the first edit does not wait for it.
      if (on && page.sheet) frame.call('editing.loadFormulas');
    }
    if (!on) return;
    checkpoints.prepare();
    if (isActive()) frame.focus();
  }

  /* Stops the input of a page without changes, for another to take its place.
     False where there are changes: they stay, and the page goes on. */
  async function holdStill() {
    const mounted = frame.current();
    if (!mounted) return false;
    const focused = document.activeElement === mounted;
    mounted.inert = true;
    if (!(await frame.hasEdits())) return true;
    mounted.inert = false;
    if (focused) mounted.focus();
    return false;
  }

  /*
    A new frame for the open document, after a save changed what the file
    holds. The page's state goes with the old frame, so the new one goes to
    where the reader was, and the edit mode is turned on again, when it
    reports in. The zoom fits again.
  */
  async function renderAgain() {
    const now = current;
    let html: string;
    try {
      ({ html } = await now.opened!.engine.render(0));
    } catch {
      // The file is saved already. The old frame stays, with its marks.
      return;
    }
    const position = await frame.ask('getPosition').catch(() => null);
    // Not over another document, nor over something typed meanwhile.
    if (current !== now || now.changes.inPage) return;
    if (!(await holdStill()) || current !== now) return;
    reading.stop();
    now.next = { edit: now.page.modeOn, position, entry: null };
    Object.assign(now.page, { modeOn: false, drawing: null, inTable: false, canUndo: false, canRedo: false });
    now.wentStale = now.behind = false;
    notes.clearStale();
    mount(html);
  }

  /*
    The document is there and says what it offers. The engine answered for the
    format and the document; the page answers for the markup it was given.
  */
  async function onReady(offers: PageCapabilities) {
    const mounted = frame.current();
    // The sandbox opens no window, and the path of an entry is no url.
    frame.call('setLinksToHost', true);
    frame.call('setPointerZoom', true);
    const { gestures, formats: keys } = offers.editing?.editable ? offers.editing : NO_EDITING;
    const [zoomed, index, scale, slideLayouts, usualLayout, count] = await Promise.all([
      frame.ask('getZoom').catch(() => 1),
      offers.pages ? frame.ask('getPage').catch(() => 0) : 0,
      offers.textScale ? frame.ask('getTextScale').catch(() => null) : null,
      gestures.includes('insertSlide') ? frame.ask('editing.slideLayouts').catch(() => []) : [],
      gestures.includes('insertSlide') ? frame.ask('editing.usualSlideLayout').catch(() => null) : null,
      current.paged ? frame.ask('getPageCount').catch(() => 0) : 0,
    ]);
    if (!mounted || frame.current() !== mounted) return;

    const { can, page, next } = current;
    can.edit &&= offers.editing?.editable === true;
    can.mark &&= offers.annotation;
    can.arrange &&= can.mark;
    can.present &&= offers.presentation;
    Object.assign(page, {
      ready: true,
      gestures,
      formats: gestures.includes('format') ? keys : [],
      sheet: offers.sheets,
      search: offers.search,
      readAloud: offers.readAloud,
      slideLayouts,
      usualLayout: usualLayout ?? 0,
      index: index ?? 0,
      count,
    });
    current.next = { edit: false, position: null, entry: null };
    heard = true;
    textSize.show(scale);
    zoom.show(zoomed || 1);
    if (page.search) search.again();
    else search.close();
    paint();
    void overview.refresh();
    if (next.edit && can.edit) setMode(true);
    // after the mode, which takes the last message away
    showDropped();
    if (next.position) frame.call('setPosition', next.position);
    if (next.entry !== null) {
      frame.focus();
      frame.call('focusEntry', next.entry);
    }
  }

  function takeSheetNames(names: string[]) {
    if (!names.length) return;
    // The sheet that is read can be the one that went.
    if (names.length !== current.sheetNames.length) reading.stop();
    current.sheetNames = names;
    notes.keepSheets(names);
    paint();
    if (current.kind.part === 'sheet') void overview.refresh();
  }

  frame.listen(
    {
      ready: (offers) => void onReady(offers),
      zoomChange: (detail) => zoom.show(detail.zoom || 1),
      textScaleChange: (scale) => textSize.show(scale || 1),
      editModeChange({ editing, reason, message }) {
        current.page.modeOn = editing;
        if (reason) alert.warn(refusalOf(reason, message));
        paint();
      },
      editChange({ dirty, canUndo, canRedo }) {
        const { changes, page, kind, sheetNames } = current;
        changes.inPage = dirty;
        Object.assign(page, { canUndo, canRedo });
        // An undo can bring back a sheet, or take one.
        if (sheetNames.length && page.gestures.includes('insertSheet')) {
          frame.ask('editing.sheetNames').then(takeSheetNames, () => {});
        }
        if (kind.part === 'slide') overview.refreshSoon();
        checkpoints.changed();
        paint();
      },
      pageChange({ page: index, count }) {
        const { page } = current;
        // Only the sheet shown is read, so another tab ends the reading.
        if (page.sheet && page.index !== (index ?? 0)) reading.stop();
        page.index = index ?? 0;
        page.count = count || page.count;
        paging.recount();
        overview.showCurrent();
        paint();
      },
      editRefused: ({ reason, message }) => alert.warn(refusalOf(reason, message)),
      annotationRefused: () => alert.warn(t('viewer.refusedLastPage')),
      cellsStale({ sheet, cells }) {
        current.wentStale ||= cells.length > 0;
        notes.showStale(sheet, cells.length);
      },
      selectionChange: strip.showSelection,
      searchChange: search.show,
      readAloud: reading.take,
      presentationChange: ({ running }) => slideShow.show(running),
      annotationChange({ count, canUndo, canRedo }) {
        current.changes.countMarks(count);
        Object.assign(current.page, { canUndo, canRedo });
        void overview.refresh();
        checkpoints.changed();
        paint();
      },
      annotationToolChange({ tool }) {
        current.page.tool = tool;
        paint();
      },
      drawingToolChange({ tool }) {
        current.page.drawing = tool;
        paint();
      },
      linkPress({ kind, href, save, name }) {
        if (kind === 'entry') void opening.openEntry(href, save, name ?? '');
        else (platform.openLink ?? openLink)(href);
      },
      error: ({ code, message }) => console.warn(`renderer error ${code}: ${message}`),
    },
    {
      focus: host.onTouch,
      press() {
        host.onTouch();
        closePopups();
      },
      escape() {
        const open = [sheetTabs.menu, ...strip.popups, search, textSize].find((part) => part.isOpen());
        if (open) open.close();
        else if (reading.isOpen()) reading.stop();
        else if (current.page.modeOn) setMode(false);
      },
      find() {
        if (current.page.search) search.open();
      },
      next: ({ step }) => host.onNext?.(step),
      print: () => void printing.start(),
      printed() {
        printing.done();
        paint();
      },
      // With Alt, the text size, where the document has one; the page zoom
      // otherwise, as the browser's own keys would.
      zoomKey({ what, text }) {
        const sizes = text && textSize.scale() !== null;
        if (what === 'fit') (sizes ? textSize.reset : zoom.fit)();
        else (sizes ? textSize : zoom).step(what === 'in' ? 1 : -1);
      },
    },
  );

  function run(command: Command) {
    const { page, can } = current;
    // Nothing is open, or not yet.
    if (!page.ready) return;
    switch (command) {
      case 'save':
      case 'save-as':
        if (can.edit || can.mark) void (command === 'save' ? saving.save() : saving.saveCopy());
        break;
      case 'print':
        void printing.start();
        break;
      case 'find':
        if (page.search) search.open();
        break;
      case 'find-next':
      case 'find-previous':
        if (page.search) search.step(command === 'find-next' ? 1 : -1);
        break;
      case 'edit-mode':
        if (can.edit || can.mark) setMode(!page.modeOn);
        break;
      case 'zoom-in':
      case 'zoom-out':
        zoom.step(command === 'zoom-in' ? 1 : -1);
        break;
      case 'zoom-fit':
        zoom.fit();
        break;
      case 'text-larger':
      case 'text-smaller':
        if (textSize.scale() !== null) textSize.step(command === 'text-larger' ? 1 : -1);
        break;
    }
  }

  async function reload() {
    const now = current;
    const { opened, can } = now;
    if (!opened || !platform.display) return true;
    const mounted = frame.current();
    if (now.changes.dirty || (can.edit && !(await holdStill()))) return false;
    try {
      const odr = await platform.loadEngine();
      if (current !== now) return true;
      await paging.renderWith(platform.display(typeInfo(odr, opened.engine.fileType), odr));
    } finally {
      // Another frame is there now, unless that failed.
      if (mounted) mounted.inert = false;
    }
    return true;
  }

  if (takesPrintKey) {
    document.addEventListener('keydown', (e) => {
      const isPrint = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p';
      if (!isPrint || !isActive() || !current.page.ready) return;
      e.preventDefault();
      void printing.start();
    }, { signal });
  }
  window.addEventListener('pagehide', () => close(true), { signal });
  reading.readVoices();

  return {
    open: opening.open,
    restore: (kept) => opening.restore(kept),
    mayGo,
    close() {
      close();
      showDocument(false);
    },
    warn(message) {
      if (alert.asks()) return false;
      alert.warn(message);
      return true;
    },
    // An entry stands for its archive.
    state: () => ({
      place: current.place ?? current.parents[0]?.place ?? null,
      origin: current.origin,
      kept: current.checkpoint,
    }),
    lookAgain: opening.lookAgain,
    detach: opening.detach,
    run,
    focus: frame.focus,
    position: () => frame.ask('getPosition').catch(() => null),
    reload,
    keepAs: (id) => saving.alone(async () => ((await hasChanges(current)) ? checkpoints.keepAs(id) : null)),
    keep: checkpoints.now,
    leave() {
      strip.closeSignature();
      slideShow.end();
      closePopups();
      reading.stop();
      alert.clearTopic('unsaved');
      checkpoints.now();
    },
    dispose() {
      close();
      life.abort();
      overview.stop();
    },
  };
}
