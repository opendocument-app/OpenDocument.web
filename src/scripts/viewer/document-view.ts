/*
  One open document: its bar, its tools and its frame. The frame runs the
  renderer's own scripts, and the engine - the wasm - stays here, holding the
  document that an edit is applied to and a save is read from.

  Everything about the document is in its `Session`. A control tells the page
  what to do; the page reports what it did, the session takes that down, and
  `paint` shows the session on every control.
*/
import type { View } from '@opendocument/odr-core';
import type { EditingCapabilities, PageCapabilities } from '@opendocument/odr-core/page';
import type { Checkpoint, Origin } from '../checkpoints';
import { t } from '../strings';
import { createAlert, type Action } from './alert';
import { createBar } from './bar';
import { createCheckpointing, type HeldCheckpoint } from './checkpointing';
import { createColourTools } from './colour-tools';
import type { Controls } from './controls';
import { createFormatTools } from './format-tools';
import { createFrame } from './frame';
import { createInsertTools } from './insert-tools';
import { openLink } from './links';
import { createMarkTools } from './mark-tools';
import type { OpenRequest } from './open-request';
import { createOpening } from './opening';
import { createOverview } from './overview';
import { createPaging } from './paging';
import type { Panel } from './panel';
import { createPrinting } from './printing';
import { createReading } from './reading';
import { refusalOf } from './refusals';
import { createSaving } from './saving';
import { createSearch } from './search';
import { newSession, type Session } from './session';
import { createSheetNotes } from './sheet-notes';
import { createSheetTabs } from './sheet-tabs';
import { createSlideShow } from './slide-show';
import { createSlideTools } from './slide-tools';
import { createTableTools } from './table-tools';
import { createTextSize } from './text-size';
import { createToolGroups } from './tool-groups';
import type { ViewContext } from './view-context';
import { createZoom } from './zoom';

/** What a view tells the page around it. */
export interface DocumentHost {
  /** The document that shows, or null when it goes. `handle` is the file that
      a save writes to, if there is one. */
  onDocument(about: { name: string; handle: FileSystemFileHandle | null } | null): void;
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
  onPlaced(handle: FileSystemFileHandle): Promise<void>;
  /** It asks about its changes, in its bar. */
  onAsk(): void;
  /** It says something while its bar does not show. */
  onAlert(message: string): void;
}

export interface DocumentViewOptions {
  controls: Controls;
  panel: Panel;
  host: DocumentHost;
  /**
   * Write a save back to the file it came from, where the browser gives the
   * page a handle to that file. Only the installable app at `/web` sets this.
   * The demo and `/tryit` keep the download, because a page in a tab must not
   * look like it changes files on the disk.
   */
  saveInPlace?: boolean;
  /** Keeps unsaved changes in this browser, and offers them after a crash. */
  autosave?: boolean;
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
  state(): { handle: FileSystemFileHandle | null; origin: Origin | null; kept: string | null };
  /** The file was opened again: loads what changed in it since. */
  lookAgain(file: File): Promise<void>;
  /** Another document takes its file: a save asks for another place. */
  detach(): void;
  /** The document goes out of sight. */
  leave(): void;
  dispose(): void;
}

const NO_EDITING: Pick<EditingCapabilities, 'gestures' | 'formats'> = { gestures: [], formats: [] };

export function createDocumentView(options: DocumentViewOptions): DocumentView {
  const { controls, panel, host, saveInPlace = false, autosave = false, takesPrintKey = false } = options;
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
  const context: ViewContext = { controls, frame, session, alert, paint, isActive, signal };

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
  const printing = createPrinting(context);

  const formats = createFormatTools(context);
  const colours = createColourTools(context, {
    markIn: (tool) => marks.recolour(tool),
    drawWithPen: () => inserts.drawWithPen(),
  });
  const tables = createTableTools(context);
  const inserts = createInsertTools(context, colours.penColour);
  const slides = createSlideTools(context);
  const marks = createMarkTools(context, colours.markColour);
  const sheetTabs = createSheetTabs(context);
  const groups = createToolGroups(controls);

  const saving = createSaving(context, saveInPlace, {
    async onPlaced(handle) {
      host.onDocument({ name: current.name, handle });
      await host.onPlaced(handle);
    },
    onSaved: () => checkpoints.forget(),
    onFileChanged: () => opening.detach(),
    onChanged: () => checkpoints.changed(),
    renderAgain,
    showUncomputed: notes.showUncomputed,
    showDropped,
  });
  const saveCopy = () => void saving.saveCopy();
  const checkpoints = createCheckpointing(context, autosave, saveCopy);
  const overview = createOverview(context, {
    changes: () => checkpoints.changesOf(current),
    slideLayout: slides.layout,
  });
  const paging = createPaging(context, {
    textScale: textSize.scale,
    remount(html) {
      overview.dropPictures();
      reading.stop();
      mount(html);
    },
  });
  const opening = createOpening(context, panel, { saveInPlace, offersKept: autosave }, {
    begin,
    showPanel: () => showDocument(false),
    show,
    onFailed: (failure) => host.onFailed(failure?.message, failure?.detail),
    mayGo,
    holdStill,
    saveCopy,
  });
  const bar = createBar(context, {
    state: () => ({
      hasVoices: reading.hasVoices(),
      hasTextSize: textSize.scale() !== null,
      isPrinting: printing.isRunning(),
    }),
    toggleMode: () => setMode(!current.page.modeOn),
    save: () => void saving.save(),
    print: printing.start,
    up: opening.up,
    close: host.onClose,
  });

  /** The page in the frame reported in, and hears calls. */
  let heard = false;
  let saidDirty = false;
  function paint() {
    const { dirty } = current.changes;
    if (dirty !== saidDirty) host.onDirty((saidDirty = dirty));
    if (!current.page.modeOn) colours.palette.close();
    for (const part of [bar, paging, formats, colours, tables, inserts, slides, marks, sheetTabs, overview]) part.paint(current);
    zoom.makeRoom(current.paged);
    // Last: it measures what the others show.
    groups.paint();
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
    const { kind, name, handle } = current;
    if (kind.part === 'sheet') {
      current.sheetNames = parts.map((view) => view.name);
      notes.keepSheets(current.sheetNames);
    }
    notes.showCut(whole?.sheetCut);
    showDocument(true);
    mount(html);
    host.onDocument({ name, handle });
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
    marks.closeSignature();
    zoom.hide();
    groups.reset();
    formats.showSelection({});
    colours.showSelection({});
    notes.clear();
    alert.clear();
    frame.unmount();
    gone.opened?.engine.close();
    paint();
    host.onDocument(null);
  }

  function closePopups() {
    colours.palette.close();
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
    const answer = await askToSave();
    if (answer === 'cancel' || current !== now) return false;
    if (answer === 'discard') return true;
    // What was typed while the file was written, or a formula half typed, stays.
    return (await saving.save()) && current === now && !(await hasChanges(now));
  }

  function askToSave() {
    return new Promise<'save' | 'discard' | 'cancel'>((resolve) => {
      const answer = (label: string, value: 'save' | 'discard' | 'cancel'): Action => [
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
      if (!on) marks.disarm();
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
      selectionChange(style) {
        formats.showSelection(style);
        colours.showSelection(style);
        const inTable = style.table === true;
        if (inTable === current.page.inTable) return;
        current.page.inTable = inTable;
        paint();
      },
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
        else openLink(href);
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
        const open = [sheetTabs.menu, colours.palette, inserts.comment, search, textSize].find((part) => part.isOpen());
        if (open) open.close();
        else if (reading.isOpen()) reading.stop();
        else if (current.page.modeOn) setMode(false);
      },
      find() {
        if (current.page.search) search.open();
      },
      print: printing.start,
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

  if (takesPrintKey) {
    document.addEventListener('keydown', (e) => {
      const isPrint = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p';
      if (!isPrint || !isActive() || !current.page.ready) return;
      e.preventDefault();
      printing.start();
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
      handle: current.handle ?? current.parents[0]?.handle ?? null,
      origin: current.origin,
      kept: current.checkpoint,
    }),
    lookAgain: opening.lookAgain,
    detach: opening.detach,
    leave() {
      marks.closeSignature();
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
