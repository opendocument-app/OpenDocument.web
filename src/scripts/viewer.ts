/*
  The viewer, shared by the demo section on the homepage, the full-screen
  page at `/tryit` and the web app at `/web`. Each mounts this against their own markup: every control is
  found by a `data-viewer-*` attribute inside the root element, and the ones a
  layout leaves out are simply absent rather than fatal.

  One viewer per page. The drop target is the window - dropping anywhere works,
  and the zone is only what lights up - so a second mount on one page would
  open the same file twice.

  The document lives in an iframe that runs the renderer's own scripts and
  nothing of ours but `frame-bridge.js`, which is written into the markup
  before it mounts. The frame is sandboxed without `allow-same-origin`, so
  this side never touches its dom: every command goes over `postMessage`, and
  every answer comes back the same way. The engine - the wasm - stays here,
  holding the one open document that an edit is applied to and a save is read
  from.
*/
import { createAutosave } from './autosave';
import {
  checkpointBytes,
  createMaker,
  discardCheckpoint,
  dropCheckpoint,
  holdCheckpoint,
  listCheckpoints,
  originOf,
  sameOrigin,
  storeCheckpoint,
  storeLogs,
  takeCheckpoint,
  type Checkpoint,
  type Made,
  type Origin,
} from './checkpoints';
import { toneOf } from './files';
import { createOverview, PICTURE_WIDTH, type Change, type Part } from './overview';
import type { PaneEvents, Shell } from './shell';
import { lang, num, t } from './strings';
import type {
  Alignment,
  AnnotationTool,
  EditGesture,
  FormatKey,
  FormatStyle,
  InsertTableLinesRequest,
  PageCapabilities,
  ReadingPosition,
  SelectionStyle,
  ToggleProperty,
} from '@opendocument/odr-core/page';
import { applyLog, type SheetOp } from './apply-log';
import { createCommentForm } from './viewer/comment';
import { byKeyboard, controlsOf, keepFocus, selectOption } from './viewer/controls';
import { blankType, detectedType, loadEngine, sameKind, typeInfo, typeNamed } from './viewer/engine';
import { createFrame, type BridgeHandlers, type PageHandlers } from './viewer/frame';
import { onLongPress } from './viewer/long-press';
import { createPalette, rememberColour } from './viewer/palette';
import { pictureOf } from './viewer/pictures';
import { createPopup } from './viewer/popup';
import { createReading } from './viewer/reading';
import { createSearch } from './viewer/search';
import { createSignaturePad, SIGNATURE_INK } from './viewer/signature';
import { createSlideShow } from './viewer/slide-show';
import { readStored, store } from './viewer/stored';
import { createTextSize, keptScale } from './viewer/text-size';
import { createZoom } from './viewer/zoom';

/*
  A sheet is written into `srcdoc` as one string, so its markup is this page's
  memory rather than a file the browser streams, and the frame parses all of
  it before anything paints. Core's own budget is 500k cells, which a styled
  ods spends at ~226 bytes each: ~108 MB for one sheet.

  50k is not a byte figure - a cell ranges from ~44 bytes in a csv to ~226 in
  a styled ods - but it is where the two cases we have both land well. An
  ordinary 40k-cell xlsx stays uncut and opens in under a second, and the
  worst sheet in the test corpus (66523x21, the business register) comes out
  at 10.8 MB and ~14s in a browser instead of 108 MB and probably never.
  Lowering it to 20k would halve that wait and start cutting the ordinary
  xlsx, which is the wrong trade for a demo. `sheetCut` is what tells the
  visitor the rest of the sheet is still there.
*/
const SHEET_CELL_BUDGET = 50000;

const DROP_ACTIVE = ['border-primary', 'bg-primary-container/30'];

/* Touch devices have no drag and drop, so "drop a document here" describes an
   action the visitor cannot perform. */
const CAN_DROP = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
/* Words are looked up when a viewer mounts, not when this module loads:
   `/web` loads the strings of its language in between. */
const idleTitleOf = () => (CAN_DROP ? t('viewer.dropHere') : t('viewer.openDocument'));

/* The width of a line the Draw tool makes. The colour of each tool is on its
   own colour input, in `#rrggbb`; the annotator takes it as 0..1 rgb. */
const INK_WIDTH = 2;

/* One page at a time, turned sideways like a book, for a pdf and for a text
   document. The two are kept apart, because a book reads well this way and a
   form does not. Off until the reader turns it on, and then kept in this
   browser, so the next pdf or text document opens the same way. */
type Paged = 'pdf' | 'text';
const PAGED_KEYS: Record<Paged, string> = {
  pdf: 'odr-pdf-page-by-page',
  text: 'odr-text-page-by-page',
};

function keptPaged(kind: Paged): boolean {
  return readStored(PAGED_KEYS[kind]) === 'true';
}

/* Which of the two a file is: a pdf, or a document of text such as odt, docx,
   doc or rtf. Plain text and markdown have no pages; neither does the rest. */
function pagedKindOf(odr: any, info: any): Paged | null {
  if (info?.extensions?.includes('pdf')) return 'pdf';
  const text =
    info?.documentType === odr.enums.DocumentType?.text &&
    info?.category === odr.enums.FileCategory?.document;
  return text ? 'text' : null;
}

/* One page at a time fills the view, without the column's gaps and shadows.
   A text document shows as pages for it. The page fits the width of the
   frame, as the column does: the automatic fit leaves a text page at 100%. */
function layOutPages(odr: any, options: Record<string, unknown>) {
  options.pageLayout = odr.enums.HtmlPageLayout?.single;
  options.pageBorders = false;
  options.textDocumentMargin = true;
  options.textDocumentPagination = true;
  options.textDocumentPageBorders = false;
  options.viewportMode = odr.enums.HtmlViewportMode?.fit_width_by_view;
}

/*
  What a refused edit says here. The page reports a reason and an English
  message meant for a console; the wording a visitor sees is the host's, and
  this is the host.
*/
const refusals = (): Record<string, string | undefined> => ({
  formula: t('viewer.refusedFormula'),
  formulaInput: t('viewer.refusedFormulaInput'),
  formulaInvalid: t('viewer.refusedFormulaInvalid'),
  array: t('viewer.refusedArray'),
  rich: t('viewer.refusedRich'),
  readOnly: t('viewer.refusedReadOnly'),
  unsupportedEdit: t('viewer.refusedUnsupported'),
  range: t('viewer.refusedRange'),
  outOfScope: t('viewer.refusedOutOfScope'),
  sheetCut: t('viewer.refusedSheetCut'),
  lastPage: t('viewer.refusedLastSlide'),
});

/* What can go in at the caret, and the call of `odr.editing` that puts it
   there. A text takes all three, a slide only the picture. */
const INSERTS: Record<string, EditGesture> = {
  picture: 'insertImage',
  table: 'insertTable',
  comment: 'insertComment',
};

/* `#rrggbb` to the 0..1 rgb triple the annotator takes. */
function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/*
  An archive entry the listing carries inline, as a base64 `data:` url. The
  listing does so for an entry whose path has no place beside it, such as one
  that climbs out with `..`.
*/
function inlineEntry(url: string): { bytes: Uint8Array; mimeType: string } {
  const match = /^data:([^;,]*)[^,]*;base64,(.*)$/s.exec(url);
  if (!match) throw new Error(t('viewer.entryUnreadable'));
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; ++i) bytes[i] = binary.charCodeAt(i);
  return { bytes, mimeType: match[1] };
}

/** A file as it was opened, to open it again. */
interface Opened {
  bytes: Uint8Array;
  name: string;
  handle: FileSystemFileHandle | null;
  /** In an archive the open document came from: the path of that entry. */
  entry?: string;
}

export interface ViewerOptions {
  /** Owns the viewer: every control is looked up inside it. */
  root: HTMLElement;
  /** Scrolled into view before a file opens, where the viewer is one section
   *  of a longer page. */
  scrollTarget?: Element | null;
  /**
   * Write a save back to the file it came from, where the browser gives the
   * page a handle to that file. Only the installable app at `/web` sets this.
   * The demo and `/tryit` keep the download, because a page in a tab must not
   * look like it changes files on the disk.
   */
  saveInPlace?: boolean;
  /** The words of the idle panel, where a page wants its own. */
  idleTitle?: string;
  idleHint?: string;
  /**
   * Told when a document shows, and with `null` when it goes. `handle` is the
   * file that a save writes to, if there is one. `/web` uses this for the
   * title of the window and for the list of recent files.
   */
  onDocument?: (doc: { name: string; handle: FileSystemFileHandle | null } | null) => void;
  /** Keeps unsaved changes in this browser, and offers them after a crash. */
  autosave?: boolean;
  /** Where the page shows several documents: opens each in a pane of its own.
   *  Without it, this viewer opens them itself. */
  elsewhere?: Pick<Shell, 'open' | 'restore'>;
  /** What a viewer in such a pane tells the shell. */
  pane?: Omit<PaneEvents, 'onDocument'>;
}

/** What `mountViewer` gives back to the page that mounts it. */
export interface Viewer {
  /** Opens a file, as a drop or a pick does. A `handle` lets a save write back
   *  to the file, where `saveInPlace` is on. */
  openFile(file: File, handle?: FileSystemFileHandle | null): Promise<void>;
  /** True where the page should stand down, because changes nobody saved
   *  would be lost: the viewer says so once, and a second try goes through. */
  wouldDiscard(): boolean;
  openBlank(name: string): Promise<void>;
  restore(kept: Checkpoint): Promise<void>;
  /** Asks for a file. Call it from a click. */
  pick(): void;
  /** Says on the start screen what did not open. */
  fail(message: string, detail: string): void;
  /** Says it over the document. False where a question is there already. */
  warn(message: string): boolean;
  /** The start screen shows again: looks for checkpoints, and what did not open is old. */
  refresh(): void;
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

export function mountViewer({
  root,
  scrollTarget = null,
  saveInPlace = false,
  idleTitle = idleTitleOf(),
  idleHint = t('viewer.idleHint'),
  onDocument,
  autosave: keepsChanges = false,
  elsewhere,
  pane,
}: ViewerOptions): Viewer {
  /** Ends what listens outside of the root, for a viewer that goes. */
  const life = new AbortController();
  const { signal } = life;
  const controls = controlsOf(root);
  const { find, need, all } = controls;

  const panel = need('panel');
  const zone = need('zone');
  const spinner = need('spinner');
  const idleIcon = need('idle-icon');
  const status = need('status');
  const hint = need('hint');
  const actions = need('actions');
  const passwordForm = need<HTMLFormElement>('password');
  const passwordInput = need<HTMLInputElement>('password-input');
  const passwordCancelBtn = need<HTMLButtonElement>('password-cancel');
  const uploadIcon = need('icon-upload');
  const lockIcon = need('icon-lock');
  const fileInput = need<HTMLInputElement>('file');
  const pickBtn = need<HTMLButtonElement>('pick');
  const sampleBtns = all<HTMLButtonElement>('sample');
  const blankBtns = all<HTMLButtonElement>('blank');
  const result = need('result');
  const frameHost = need('frame-host');
  const filename = need('filename');
  const kindDot = need('kind');
  const upBtn = need<HTMLButtonElement>('up');
  const resetBtn = need<HTMLButtonElement>('reset');
  const cutNote = need('cut');
  const staleNote = need('stale');
  const alertNote = need('alert');
  const keptList = find('kept');
  const penBtn = need<HTMLButtonElement>('pen');
  const penIcon = need('pen-icon');
  const penDone = need('pen-done');
  const penEdit = need('pen-edit');
  const penMark = need('pen-mark');
  const saveBtn = need<HTMLButtonElement>('save');
  const strip = need('strip');
  const tools = need('tools');
  const backBtn = need<HTMLButtonElement>('back');
  const groupBtns = all<HTMLButtonElement>('group');
  const groupedEls = all('in');
  const wideEls = all('wide');
  const formatGroup = need('format');
  const styleBtns = all<HTMLButtonElement>('style');
  const highlightBtn = need<HTMLButtonElement>('highlight');
  const textColorBtn = need<HTMLButtonElement>('text-color');
  const colorInput = need<HTMLInputElement>('color');
  const colorBar = need('color-bar');
  const highlightColorInput = need<HTMLInputElement>('highlight-color');
  const highlightBar = need('highlight-bar');
  const fillBtn = need<HTMLButtonElement>('fill');
  const fillColorInput = need<HTMLInputElement>('fill-color');
  const fillBar = need('fill-bar');
  const paletteOpenBtns = all<HTMLButtonElement>('palette-open');
  const alignBtns = all<HTMLButtonElement>('align');
  const structureGroup = need('structure');
  const structureBtns = all<HTMLButtonElement>('structure-call');
  const sizeSelect = need<HTMLSelectElement>('size');
  const sizeStepBtns = all<HTMLButtonElement>('size-step');
  const keyedEls = all('key');
  const fontSelect = need<HTMLSelectElement>('font');
  const listsGroup = need('lists');
  const indentBtns = all<HTMLButtonElement>('indent');
  const labelSelect = need<HTMLSelectElement>('label');
  const restartBtn = need<HTMLButtonElement>('restart');
  const insertsGroup = need('inserts');
  const insertBtns = all<HTMLButtonElement>('insert');
  const imageInput = need<HTMLInputElement>('image');
  const drawGroup = need('drawing');
  const drawBtns = all<HTMLButtonElement>('draw');
  const penColorInput = need<HTMLInputElement>('pen-color');
  const penBar = need('pen-bar');
  const overviewOpenBtns = all<HTMLButtonElement>('overview-open');
  const overviewStrip = need('overview-strip');
  const overviewLine = need('overview-line');
  const overviewTitle = need('overview-title');
  const overviewHistory = need('overview-history');
  const partBtns = all<HTMLButtonElement>('part');
  const signToast = need('sign-toast');
  const printBtn = need<HTMLButtonElement>('print');
  const presentBtn = need<HTMLButtonElement>('present');
  const scaleOpenBtn = need<HTMLButtonElement>('scale-open');
  const pagedBtn = need<HTMLButtonElement>('paged');
  const pageTurn = need('page-turn');
  const pageStepBtns = all<HTMLButtonElement>('page-step');
  const pageNumber = need('page-number');
  const slidesGroup = need('slides');
  const slideOnly = all('slide-only');
  const slideBtns = all<HTMLButtonElement>('slide-call');
  const layoutSelect = need<HTMLSelectElement>('layout');
  const sheetTabs = need('sheets');
  const sheetList = need('sheet-list');
  const sheetNewBtn = need<HTMLButtonElement>('sheet-new');
  const sheetMoreBtn = need<HTMLButtonElement>('sheet-more');
  const sheetMenu = need('sheet-menu');
  const sheetMoveBtns = all<HTMLButtonElement>('sheet-move');
  const sheetDeleteBtn = need<HTMLButtonElement>('sheet-delete');
  const markGroups = all('mark');
  const toolBtns = all<HTMLButtonElement>('tool');
  const toolColors = all<HTMLInputElement>('tool-color');
  const toolBars = all('tool-bar');
  const history = need('history');
  /* In the bar on a phone, at the end of the strip in a wide window. */
  const undoBtns = all<HTMLButtonElement>('undo');
  const redoBtns = all<HTMLButtonElement>('redo');
  const findOpenBtn = need<HTMLButtonElement>('find-open');
  const readOpenBtn = need<HTMLButtonElement>('read-open');
  /* Everything about the open document. Inside the hidden box on the demo, and
     the right-hand half of the page's only bar on `/tryit`, which has to empty
     itself when the document goes. */
  const openOnly = all('open');
  /* Only the demo has these: links out to the full-screen page, which is
     pointless on the full-screen page itself. */
  const expandLinks = all('expand');

  const frame = createFrame(frameHost, signal);
  let currentDoc: any = null;
  /** What to call the bytes a save hands back; the type the document opened as. */
  let currentMime = 'application/octet-stream';
  let currentName = 'document';
  /** The file on the disk that a save writes back to. Only with `saveInPlace`,
      and only where the browser gave the page a handle to the file. */
  let currentHandle: FileSystemFileHandle | null = null;
  /** The open document where it is an archive, kept to open again on the way
      back from one of its entries. */
  let archive: Opened | null = null;
  /** The archives the open document was opened from, the innermost last. */
  let parents: Opened[] = [];

  /** What the open document takes, settled once the frame reports in. */
  let canEdit = false;
  let canFormat = false;
  let canMark = false;
  /** A sheet: the format buttons act on the selected cells, which take a
      fill in place of a highlight and no justify. */
  let sheet = false;
  /** Turn the edit mode on when the next frame reports in: for a blank
      document, and for a sheet rendered again after a save. */
  let editOnReady = false;
  /** Whether the pen has been pressed: edit mode, or the marking tools shown. */
  let modeOn = false;
  /** The tool the frame reports as armed, which is what the buttons show. */
  let armedTool: string | null = null;
  /** What the page's log holds, as it reports it. */
  let editDirty = false;
  /** The logs that the page handed over and the engine does not have yet. */
  let taken: string[] = [];
  let canUndo = false;
  let canRedo = false;
  /** Marks and page changes of a pdf that no save carries yet. */
  let marksDirty = false;
  /** A save carried marks, so taking one back is a change too. */
  let marksSaved = false;
  /** Grows with each change of the marks, to tell one made during a save. */
  let marksVersion = 0;
  /** Set once edits nobody saved have been reported, so the second attempt at
      whatever would drop them goes through. */
  let discardArmed = false;
  /** Whether the page has `odr.search`, as the frame reports it. */
  let canFind = false;
  /** Whether the page has `odr.readAloud`, as the frame reports it. */
  let canRead = false;

  /** The keys `odr.editing.format` takes in this document. */
  let formatKeys: FormatKey[] = [];
  /** The calls of `odr.editing` this page takes. */
  let gestures: EditGesture[] = [];
  /** The pen or the eraser of a document, armed until it is pressed again. */
  let drawing: 'pen' | 'eraser' | null = null;
  /** What can go in at the caret: `picture`, `table`, `comment`. */
  let inserts: string[] = [];
  /** Whether the caret is in a table of a text. */
  let inTable = false;
  /** The kind of list the selection is in. */
  let list: string | null = null;
  /** Whether the pages of the open pdf can be moved, turned, added and
      removed. Its permissions can refuse that and still take marks. */
  let canArrange = false;
  let canPresent = false;
  let isDrawing = false;
  /** The frame is there to print. */
  let canPrint = false;
  /** False for a pdf that refuses a print: the renderer prints it blank. */
  let mayPrint = true;
  /** The frame gets ready to print, or its print dialog is open. */
  let printing = false;
  /** The title of the page, while a print has the document's name in its place. */
  let pageTitle: string | null = null;
  /** The layouts a new slide starts from, as the page names them, and
      whether its pages take a text box. A drawing has the box only. */
  let slideLayouts: string[] = [];
  let textBoxes = false;

  /** The page adds, removes and moves sheets: an editable workbook, no csv. */
  let sheetEdits = false;
  /** The names of the sheets: the engine's views after the first, and after
      an edit what the page answers. */
  let sheetNames: string[] = [];
  /** The sheet or slide the page shows, from 0, as it reports it. */
  let pageIndex = 0;
  /** Whether the open document can show one page at a time, and as which
      kind; whether it does; and the pages it has laid out so far. */
  let pagedKind: Paged | null = null;
  let paged = false;
  /** A switch under way: a second press waits for the first to finish. */
  let pagedSwitching = false;
  let pageCount = 0;
  /** What opens the document again in another layout: the bytes last saved,
      or the type of a blank one, and the options it opened with. */
  let reopen: { bytes: Uint8Array | null; blank: number | undefined; options: Record<string, unknown> } | null = null;
  /** Where the reader was, for the next frame to go to once it reports in. */
  let positionOnReady: ReadingPosition | null = null;
  /** The archive entry that takes the focus once the frame reports in. */
  let entryOnReady: string | null = null;
  /** What the logs of the page apply to: the file as it was opened. */
  let logBase: Uint8Array | null = null;
  /** The open document is a checkpoint, which its file does not have yet. */
  let restored = false;
  /** The checkpoint that this document is, from the start of its restore. */
  let keptId: string | null = null;
  /** It is on its way to the screen. */
  let restoring = false;
  /** Grows with each open and close, so that an open that is overtaken stops. */
  let opening = 0;
  /** The file of the document as it was opened or last saved. */
  let origin: Origin | null = null;
  /** The logs that the engine has, in order. */
  let applied: string[] = [];
  /** What the overview lists; null for a document without parts. */
  let overviewKind: 'page' | 'slide' | 'sheet' | null = null;
  /** Edits the engine holds and no file does yet: a save under way, or one
      that failed. */
  let engineDirty = false;

  /** Settles the open password prompt: the password, or null for a cancel. */
  let passwordAnswer: ((password: string | null) => void) | null = null;
  /** The document came with a password, and a save encrypts with the same. */
  let encrypted = false;
  /** The password that decrypted the document, for a save that encrypts. */
  let savePassword: string | null = null;

  const comment = createCommentForm(controls, frame);
  const zoom = createZoom(controls, frame);
  const search = createSearch(controls, frame);
  const textSize = createTextSize(controls, frame, signal);
  const reading = createReading(controls, frame, {
    onVoices: paintChrome,
    onFailed: () => showAlert(t('viewer.voiceFailed'), 'warn'),
  }, signal);
  const slideShow = createSlideShow(controls, frame, {
    // The slide the edits act on, which need not be the top one in view.
    startSlide: async () => (modeOn ? frame.ask('editing.currentSlide') : null),
    onStart: () => reading.stop(),
  }, signal);
  const signature = createSignaturePad(controls, stampSignature);
  const palette = createPalette({
    box: need('palette'),
    openers: [textColorBtn, ...paletteOpenBtns],
    pageColours: async () => (canEdit ? frame.ask('editing.documentColors') : []),
    signal,
  });
  const sheetMenuPopup = createPopup({ box: sheetMenu, openers: () => [sheetMoreBtn], side: 'above', signal });

  /** False for a document beside or behind the one in use: it must not take the focus. */
  const inFront = () => pane?.isActive() !== false;
  const dirty = () => editDirty || engineDirty || marksDirty || taken.length > 0 || restored;

  const format = (style: FormatStyle) => frame.call('editing.format', style);

  function showName() {
    filename.textContent = currentName;
    kindDot.className = `${kindDot.dataset.viewerKind} ${toneOf(currentName)}`;
  }

  /** Swaps the page between the idle panel and a mounted document. */
  function showResult(on: boolean) {
    panel.hidden = on;
    result.hidden = !on;
    for (const el of openOnly) el.hidden = !on;
    pane?.onShown();
  }

  function setBusy(message: string) {
    passwordForm.hidden = true;
    spinner.hidden = false;
    idleIcon.hidden = true;
    actions.hidden = true;
    hint.hidden = true;
    status.textContent = message;
  }

  function setIdle(message: string, detail: string, isError = false) {
    passwordForm.hidden = true;
    uploadIcon.hidden = false;
    lockIcon.hidden = true;
    spinner.hidden = true;
    idleIcon.hidden = false;
    actions.hidden = false;
    hint.hidden = false;
    status.textContent = message;
    hint.textContent = detail;
    status.classList.toggle('text-red-600', isError);
    status.classList.toggle('dark:text-red-400', isError);
  }

  /* Lets the busy message actually paint before `render()` blocks the thread. */
  const nextFrame = () =>
    new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      requestAnimationFrame(() => requestAnimationFrame(finish));
      // A background tab fires no animation frames at all, so this is not a
      // belt-and-braces fallback: without it, a document opened just before
      // switching tabs strands the panel on "Opening…" until you come back.
      setTimeout(finish, 50);
    });

  /*
    The panel asks for the password of an encrypted document. The promise
    gives the password, or null if the visitor cancels or another document
    replaces this one. `wrong` is true after a password that did not decrypt.
  */
  function askPassword(name: string, wrong: boolean): Promise<string | null> {
    // An archive entry asks while the archive's result is still up.
    showResult(false);
    spinner.hidden = true;
    idleIcon.hidden = false;
    actions.hidden = true;
    hint.hidden = false;
    status.textContent = wrong ? t('viewer.wrongPassword') : t('viewer.isEncrypted', { name });
    hint.textContent = wrong ? t('viewer.typePasswordAgain', { name }) : t('viewer.typePassword');
    status.classList.toggle('text-red-600', wrong);
    status.classList.toggle('dark:text-red-400', wrong);
    uploadIcon.hidden = true;
    lockIcon.hidden = false;
    passwordForm.hidden = false;
    passwordInput.value = '';
    if (inFront()) passwordInput.focus();
    return new Promise((resolve) => {
      passwordAnswer = resolve;
    });
  }

  function friendlyError(e: any, name: string) {
    switch (e?.name) {
      case 'UnsupportedFileType':
      case 'UnknownFileType':
        return [t('viewer.notAFormat', { name }), t('viewer.tryFormats')];
      case 'FileEncrypted':
        return [t('viewer.isEncrypted', { name }), t('viewer.openAgainWithPassword')];
      case 'FileNotFound':
      case 'NoDocumentFile':
        return [t('viewer.couldNotRead', { name }), t('viewer.emptyOrTruncated')];
      default:
        return [t('viewer.couldNotOpen', { name }), e?.message ? String(e.message) : t('viewer.unknownError')];
    }
  }

  /*
    A sheet bigger than the budget is written short, and `sheetCut` is the only
    thing that says so - the `<table>` just ends. Saying which way it was cut
    beats a vague "some rows are missing", and the apps have no such budget, so
    the honest sentence is also the one that sells them.
  */
  function showCut(cut: any) {
    if (!cut) {
      cutNote.hidden = true;
      return;
    }
    const n = num;
    const rows = cut.renderedRows < cut.contentRows;
    const columns = cut.renderedColumns < cut.contentColumns;
    if (!rows && !columns) {
      cutNote.hidden = true;
      return;
    }
    cutNote.textContent =
      rows && columns
        ? t('viewer.cutBoth', {
            rowsShown: n(cut.renderedRows),
            rowsTotal: n(cut.contentRows),
            columnsShown: n(cut.renderedColumns),
            columnsTotal: n(cut.contentColumns),
          })
        : rows
          ? t('viewer.cutRows', { shown: n(cut.renderedRows), total: n(cut.contentRows) })
          : t('viewer.cutColumns', { shown: n(cut.renderedColumns), total: n(cut.contentColumns) });
    cutNote.hidden = false;
  }

  /* What went wrong with an edit, and the one warning before unsaved changes
     are thrown away. Everything else the viewer has to say it says on the idle
     panel, which is not on screen while a document is. A refusal is news for
     a moment and then in the way, so it clears itself. */
  const ALERT_TONES = {
    error: ['bg-red-50', 'text-red-700', 'dark:bg-red-950/40', 'dark:text-red-300'],
    warn: ['bg-amber-50', 'text-amber-800', 'dark:bg-amber-950/40', 'dark:text-amber-200'],
  };
  let alertTimer: number | undefined;
  /** The alert is the one about changes that are not kept. */
  let saysNotKept = false;
  function actionButton([label, run]: Action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mr-3 font-semibold underline underline-offset-2 hover:no-underline';
    button.textContent = label;
    button.addEventListener('click', run);
    return button;
  }
  type Action = [label: string, run: () => void];
  /* An alert with a choice in it stays until the choice is made. */
  function showAlert(message: string | null, tone: keyof typeof ALERT_TONES = 'error', actions: Action[] = []) {
    window.clearTimeout(alertTimer);
    saysNotKept = false;
    alertNote.textContent = message ?? '';
    if (actions.length) alertNote.append(' ', ...actions.map(actionButton));
    alertNote.hidden = !message;
    for (const t of Object.values(ALERT_TONES)) alertNote.classList.remove(...t);
    if (message) alertNote.classList.add(...ALERT_TONES[tone]);
    if (message && tone === 'warn' && !actions.length) {
      alertTimer = window.setTimeout(() => showAlert(null), 6000);
    }
    // Its bar does not show now. The question of a close comes to the front itself.
    if (message && tone === 'error' && !inFront() && message !== t('viewer.unsavedWarning')) pane?.onAlert(message);
  }

  /*
    The page computes the formula cells of a sheet as the visitor edits. It
    marks a formula cell as stale only if the evaluator has no answer for
    it. The engine tries again: a save calls `recalculate()`, and the sheet
    is rendered again with the new results. This says what the mark means
    until then.
  */
  /** Set until the sheet is rendered again: a save takes the marks off. */
  let wentStale = false;
  /** The engine computed cells that the page still shows with their old value. */
  let behind = false;
  /** The engine refused edits of the page, and the user has not read so yet. */
  let dropped = false;
  /** Why the engine has only half of a log. No save can go on from there. */
  let halfDone: Error | null = null;
  function showDropped() {
    if (dropped) showAlert(t('viewer.editsDropped'));
    dropped = false;
  }
  function showStale(count: number) {
    if (count) wentStale = true;
    if (!count) {
      staleNote.hidden = true;
      return;
    }
    staleNote.textContent = t('viewer.staleAfterEdit', { count: num(count) });
    staleNote.hidden = false;
  }

  /*
    What `recalculate()` could not do: a formula with a function that the
    evaluator does not know, or a cycle in a document that does not iterate.
  */
  function showUncomputed(recalc: any) {
    const count = (recalc?.unevaluated?.length ?? 0) + (recalc?.circular?.length ?? 0);
    if (!count) return;
    staleNote.textContent = t('viewer.staleOnOpen', { count: num(count) });
    staleNote.hidden = false;
  }

  /* The bar and the strip, from the state above. */
  let saidDirty = false;
  function paintChrome() {
    if (dirty() !== saidDirty) {
      saidDirty = !saidDirty;
      pane?.onDirty(saidDirty);
    }
    const changeable = canEdit || canMark;
    penBtn.hidden = !changeable;
    saveBtn.hidden = !(changeable && (modeOn || dirty()));
    findOpenBtn.hidden = !canFind;
    readOpenBtn.hidden = !(canRead && reading.hasVoices());
    penEdit.hidden = canMark;
    penMark.hidden = !canMark;
    const penLabel = modeOn
      ? t('viewer.done')
      : canMark
        ? canArrange
          ? t('viewer.markOrArrange')
          : t('viewer.markUp')
        : t('viewer.edit');
    // what to do with the frame, where the strip has no room to say it
    penBtn.title = modeOn ? `${penLabel}. ${editHint()}` : penLabel;
    penBtn.setAttribute('aria-label', penLabel);
    penBtn.setAttribute('aria-pressed', String(modeOn));
    /* Filled while it is a mode rather than a way into one: the frame below is
       taking typing or marks, and the bar should say so without a word. */
    penIcon.classList.toggle('sm:hidden', modeOn);
    penDone.hidden = !modeOn;
    penBtn.classList.toggle('sm:px-3', modeOn);
    penBtn.classList.toggle('bg-primary', modeOn);
    penBtn.classList.toggle('text-on-primary', modeOn);
    penBtn.classList.toggle('border-transparent', modeOn);
    penBtn.classList.toggle('border-outline', !modeOn);
    penBtn.classList.toggle('hover:bg-surface', !modeOn);

    saveBtn.disabled = !dirty();
    const saveLabel = currentHandle
      ? t('viewer.saveTo', { name: currentName })
      : canMark
        ? t('viewer.savePdf')
        : t('viewer.saveDocument');
    saveBtn.title = saveLabel;

    printBtn.hidden = !(canPrint && mayPrint);
    printBtn.disabled = printing;
    presentBtn.hidden = !canPresent;
    scaleOpenBtn.hidden = textSize.scale() === null;
    // A phone's bar has no room for them beside undo and redo.
    for (const b of [presentBtn, scaleOpenBtn, readOpenBtn]) b.classList.toggle('max-sm:hidden', modeOn);
    // Nor for Print beside Save.
    printBtn.classList.toggle('max-sm:hidden', !saveBtn.hidden);
    // A new layout is a new render, which would drop an edit, so it waits
    // for the pen to go up and for the changes to be saved.
    pagedBtn.hidden = !pagedKind || modeOn;
    pagedBtn.disabled = dirty() || pagedSwitching;
    pagedBtn.setAttribute('aria-pressed', String(paged));
    pageTurn.hidden = !paged;
    // A phone's bar has no room for the zoom beside them, and a page fills
    // the view.
    zoom.makeRoom(paged);
    if (paged) {
      const count = Math.max(pageCount, pageIndex + 1);
      pageNumber.textContent = `${num(pageIndex + 1)} / ${num(count)}`;
      pageNumber.setAttribute('aria-label', t('viewer.pageOf', { page: num(pageIndex + 1), count: num(count) }));
      for (const b of pageStepBtns) {
        const to = pageIndex + Number(b.dataset.viewerPageStep);
        b.disabled = to < 0 || to >= count;
      }
    }

    strip.hidden = !modeOn;
    history.hidden = !modeOn;
    if (!modeOn) {
      palette.close();
      comment.close();
    }
    formatGroup.hidden = !canFormat;
    for (const el of keyedEls) el.hidden = !((el.dataset.viewerKey ?? '').split(' ') as FormatKey[]).some(takes);
    listsGroup.hidden = !(canFormat && (takes('list') || gestures.includes('shiftIndent')));
    for (const b of indentBtns) b.hidden = !gestures.includes('shiftIndent');
    insertsGroup.hidden = !(canEdit && inserts.length);
    for (const b of insertBtns) b.hidden = !inserts.includes(b.dataset.viewerInsert ?? '');
    drawGroup.hidden = !(canEdit && gestures.includes('setTool'));
    drawGroup.dataset.viewerIn = sheet ? 'draw' : 'insert';
    for (const b of drawBtns) b.setAttribute('aria-pressed', String(b.dataset.viewerDraw === drawing));
    // a sheet's fill takes the highlight's place
    highlightBtn.hidden = sheet;
    fillBtn.hidden = !sheet;
    for (const b of paletteOpenBtns) {
      if (toolOf(b) === 'highlight') b.hidden = sheet;
      if (toolOf(b) === 'fill') b.hidden = !sheet;
    }
    for (const b of alignBtns) b.hidden = sheet && b.dataset.viewerAlign === 'justify';
    // In a text, the rows and columns are those of the table the caret is in.
    structureGroup.hidden = !(canEdit && (sheet ? gestures.includes('insertRows') : inTable));
    for (const b of structureBtns) {
      if (b.dataset.viewerStructureCall === 'removeTable') b.hidden = sheet;
    }
    slidesGroup.hidden = !(canEdit && (slideLayouts.length > 0 || textBoxes));
    for (const el of slideOnly) el.hidden = slideLayouts.length === 0;
    paintTabs();
    for (const el of markGroups) el.hidden = !canMark;
    const changing = arranges();
    const kind = overviewKind;
    const inStrip = modeOn && kind !== null && kind !== 'sheet';
    overviewStrip.hidden = !inStrip || (kind === 'page' && !canArrange);
    overviewLine.style.display = overviewStrip.hidden ? 'none' : '';
    for (const b of overviewOpenBtns) {
      if (!overviewStrip.contains(b)) {
        b.hidden = kind === null || (inStrip && !overviewStrip.hidden) || (kind === 'sheet' && sheetNames.length < 2);
        // A wide window has the tabs of a workbook.
        b.classList.toggle('sm:hidden', kind === 'sheet');
      }
      if (kind) b.title = b.ariaLabel = OVERVIEW_WORDS[kind].title();
    }
    overviewHistory.hidden = !changing;
    overview.setChangeable(changing);
    for (const b of undoBtns) b.disabled = !canUndo;
    for (const b of redoBtns) b.disabled = !canRedo;
    for (const b of toolBtns) {
      b.setAttribute('aria-pressed', String(b.dataset.viewerTool === armedTool));
    }
    // a closed group shows that its pen or marker is on
    const armed = [...drawBtns, ...toolBtns].find((b) => b.getAttribute('aria-pressed') === 'true');
    const armedIn = armed?.closest<HTMLElement>('[data-viewer-in]')?.dataset.viewerIn;
    for (const b of groupBtns) {
      if (armedIn && b.dataset.viewerGroup === armedIn) b.setAttribute('aria-pressed', 'true');
      else b.removeAttribute('aria-pressed');
    }
    signToast.hidden = armedTool !== 'stamp';
    layoutStrip();
  }

  /* What to do with the frame below while the pen is down. */
  function editHint() {
    return canMark
      ? t('viewer.hintMark')
      : sheet
        ? canFormat
          ? t('viewer.hintSheetFormat')
          : t('viewer.hintSheetPlain')
        : slideLayouts.length
          ? t('viewer.hintSlides')
          : textBoxes
            ? t('viewer.hintTextBoxes')
            : canFormat
              ? takes('underline')
                ? t('viewer.hintTextUnderline')
                : t('viewer.hintText')
              : t('viewer.hintPlain');
  }

  /** Whether the selection can be given this property. */
  function takes(key: FormatKey) {
    return formatKeys.includes(key);
  }

  /*
    The strip in one row, every group opened out, where it fits. Where it does
    not, groups close into their buttons, one at a time, until
    it does; on a phone that leaves the quick tools and a button per group. A
    group button swaps the row for that group's tools and a way back.
  */
  const COLLAPSE = ['draw', 'insert', 'list', 'slide', 'table', 'lines', 'text'];
  let openGroup: string | null = null;

  function layoutStrip() {
    if (strip.hidden) return;
    const groups = new Set<string>();
    for (const el of groupedEls) if (!el.closest('[hidden]')) groups.add(el.dataset.viewerIn ?? '');

    const closed = new Set<string>();
    const apply = (open: string | null) => {
      const shown = (group: string) => (open === null ? !closed.has(group) : group === open);
      for (const el of groupedEls) el.style.display = shown(el.dataset.viewerIn ?? '') ? '' : 'none';
      for (const el of wideEls) {
        const group = el.dataset.viewerWide ?? '';
        el.style.display = open === null && groups.has(group) && !closed.has(group) ? '' : 'none';
      }
      for (const b of groupBtns) b.hidden = !(open === null && closed.has(b.dataset.viewerGroup ?? ''));
      backBtn.hidden = open === null;
    };
    apply(null);
    for (const group of COLLAPSE) {
      if (tools.scrollWidth <= tools.clientWidth + 1) break;
      if (!groups.has(group)) continue;
      closed.add(group);
      apply(null);
    }
    if (openGroup !== null && !closed.has(openGroup)) openGroup = null;
    if (openGroup !== null) apply(openGroup);
  }

  function openStripGroup(group: string | null, fromKeyboard: boolean) {
    const from = openGroup;
    openGroup = group;
    layoutStrip();
    if (fromKeyboard) {
      (group === null
        ? groupBtns.find((b) => b.dataset.viewerGroup === from)
        : backBtn
      )?.focus();
    }
  }

  /*
    The tabs of a workbook. The page shows one sheet at a time
    (`pageLayout: single`) and turns to a tab on `setPage`; what it reports
    back as `pageChange` is what the tabs show as pressed, so a sheet that a
    search or a link turned to is pressed too. A csv has one sheet and no tab.
  */
  function paintTabs() {
    const changing = canEdit && sheetEdits && modeOn;
    sheetTabs.hidden = !(sheet && (sheetNames.length > 1 || changing));
    sheetNewBtn.hidden = sheetMoreBtn.hidden = !changing;
    if (!changing) sheetMenuPopup.close();
    if (sheetTabs.hidden) return;
    if (sheetList.childElementCount !== sheetNames.length) {
      sheetList.replaceChildren(
        ...sheetNames.map((name, i) => {
          const tab = document.createElement('button');
          tab.type = 'button';
          tab.setAttribute('role', 'tab');
          tab.textContent = name;
          tab.className =
            'shrink-0 rounded-md border border-transparent px-2.5 py-0.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface aria-selected:border-outline-variant aria-selected:bg-surface aria-selected:text-on-surface';
          keepFocus(tab);
          tab.addEventListener('click', () => turnToSheet(i));
          // A long press on a touch screen comes as this too.
          tab.addEventListener('contextmenu', (e) => {
            if (sheetMoreBtn.hidden) return;
            e.preventDefault();
            turnToSheet(i);
            if (i !== pageIndex) reading.stop();
            pageIndex = i;
            paintTabs();
            openSheetMenu(tab);
          });
          return tab;
        }),
      );
    }
    [...sheetList.children].forEach((tab, i) => {
      (tab as HTMLElement).textContent = sheetNames[i];
      if (i === pageIndex && tab.getAttribute('aria-selected') !== 'true') showTab(tab);
      tab.setAttribute('aria-selected', String(i === pageIndex));
    });
  }

  /* A cell still open is taken first: its editor would stay over the other sheet. */
  function turnToSheet(index: number) {
    frame.tellBridge({ type: 'closeCell' });
    frame.call('setPage', index);
  }

  /* Only the row of tabs moves. `scrollIntoView` could move the page around it too. */
  function showTab(tab: Element) {
    const row = sheetList.getBoundingClientRect();
    const at = tab.getBoundingClientRect();
    if (at.left < row.left) sheetList.scrollLeft -= row.left - at.left;
    else if (at.right > row.right) sheetList.scrollLeft += at.right - row.right;
  }

  /* What moves or deletes the sheet shown, above the tab or the arrow. */
  function openSheetMenu(at: HTMLElement, focus = false) {
    for (const b of sheetMoveBtns) {
      const to = pageIndex + Number(b.dataset.viewerSheetMove);
      b.disabled = to < 0 || to >= sheetNames.length;
    }
    sheetDeleteBtn.disabled = sheetNames.length < 2;
    sheetMenuPopup.open(sheetMoreBtn, { at, focus });
  }

  /* The names of the sheets, as the engine lists its views: the first is the
     whole document, every one after it a sheet. */
  function readSheetNames() {
    try {
      return (currentDoc.listViews() as { name: string }[]).slice(1).map((v) => v.name);
    } catch {
      return [];
    }
  }

  /* The buttons show what the selection has, as the page reports it: a key
     per property the selected runs or cells agree on, and none where they
     differ. */
  function paintSelection(style: SelectionStyle) {
    const pressed: Record<string, boolean> = {
      superscript: style.position === 'super',
      subscript: style.position === 'sub',
      orderedList: style.list === 'ordered',
      unorderedList: style.list === 'unordered',
    };
    for (const b of styleBtns) {
      const name = b.dataset.viewerStyle ?? '';
      b.setAttribute('aria-pressed', String(pressed[name] ?? style[name as ToggleProperty & keyof SelectionStyle] === true));
    }
    paintFont(typeof style.font === 'string' ? style.font : '');
    paintList(style);
    selectedColor = typeof style.color === 'string' ? style.color : null;
    // the bars keep the colour picked last, which a press applies, as in the apps
    highlightBtn.setAttribute('aria-pressed', String(typeof style.highlight === 'string'));
    fillBtn.setAttribute('aria-pressed', String(typeof style.fill === 'string'));
    for (const b of alignBtns) {
      b.setAttribute('aria-pressed', String(style.align === b.dataset.viewerAlign));
    }
    const size = typeof style.size === 'string' ? style.size : '';
    selectOption(sizeSelect, size);
    selectedSize = parseFloat(size) || null;
    paintSizeSteps();
  }

  /* The select has the families most computers have, and the one the
     selection is in. */
  function paintFont(font: string) {
    fontSelect.querySelector('[data-own]')?.remove();
    if (font && ![...fontSelect.options].some((o) => o.value === font)) {
      const option = new Option(font, font);
      option.dataset.own = '';
      fontSelect.add(option, 1);
    }
    fontSelect.value = font;
  }

  const LABELS: Record<string, { label: object; name: string }[]> = JSON.parse(
    labelSelect.dataset.labels ?? '{}',
  );

  /* A slide's list counts through, so it takes no start of its own. */
  function paintList(style: SelectionStyle) {
    const kind = typeof style.list === 'string' ? style.list : null;
    if (kind !== list || !labelSelect.options.length) {
      labelSelect.replaceChildren(
        new Option('–', ''),
        ...(LABELS[kind ?? ''] ?? []).map(({ label, name }) => new Option(name, JSON.stringify(label))),
      );
    }
    list = kind;
    const label = style.listLabel ? JSON.stringify(style.listLabel) : '';
    selectOption(labelSelect, label);
    labelSelect.disabled = list === null;
    restartBtn.disabled = !('listStart' in style) || slideLayouts.length > 0;
    restartBtn.setAttribute('aria-pressed', String(typeof style.listStart === 'number'));
  }

  /* A step is there while the selection has one size and a next one that way. */
  function paintSizeSteps() {
    for (const b of sizeStepBtns) b.disabled = nextSize(Number(b.dataset.viewerSizeStep)) === undefined;
  }

  /** The size the selection has, in points; none where its runs differ. */
  let selectedSize: number | null = null;

  /** The next of the select's sizes above or below the selection's. */
  function nextSize(step: number) {
    const current = selectedSize;
    if (current === null) return undefined;
    const sizes = [...sizeSelect.options].map((o) => parseFloat(o.value)).filter((n) => n > 0);
    return step > 0 ? sizes.find((n) => n > current) : sizes.findLast((n) => n < current);
  }

  function stepSize(step: number) {
    const next = nextSize(step);
    if (next) format({ size: `${next}pt` });
  }

  /*
    The pen. For a document it asks the page to turn its editing mode on, and
    the page's own answer - `editMode` below - is what flips the button. For a
    pdf it only opens the strip of marking tools, and closing the strip
    disarms whatever tool is armed. The annotator has no mode to report, so the
    button flips here.
  */
  function setMode(on: boolean) {
    showAlert(null);
    if (canMark) {
      modeOn = on;
      if (!on) sendTool(null);
      paintChrome();
    } else if (canEdit) {
      frame.call(on ? 'editing.enable' : 'editing.disable');
      // A sheet computes its formula cells in the page. The module loads now,
      // so that the first edit does not wait for it.
      if (on && sheet) frame.call('editing.loadFormulas');
    }
    if (on && keepsChanges) maker.warm();
    if (on && inFront()) frame.focus();
  }

  /** The colour a marking tool uses, from its own input. */
  function colorOf(tool: string): string {
    return toolColors.find((i) => i.dataset.viewerToolColor === tool)?.value ?? '#000000';
  }

  /*
    A tool button does one of three things, and only the page can tell which,
    because only the page can see the selection. The annotator's `press`
    decides: with text selected, the tool marks that selection once, and then
    no tool stays armed. Without a selection, a press arms the tool, and a
    second press disarms it. An armed tool marks every selection as it is
    made. The pen sends null, so it disarms outright.

    A new colour for a tool goes to `recolor`, which acts as the document
    editor's highlight colour does: it marks a selection once, and it recolours
    the tool if the tool is armed. Otherwise only the input keeps the colour.

    A signature goes where the next tap is and never onto a selection, so it is
    armed without `press`. A second press disarms it too.
  */
  function sendTool(tool: AnnotationTool | null, recolor = false) {
    if (tool === 'stamp') {
      const strokes = signature.current();
      if (!strokes) signature.open();
      else if (armedTool === 'stamp') frame.call('annotation.setTool', null);
      else stampSignature(strokes);
    } else if (tool) {
      const style = { color: rgbOf(colorOf(tool)), width: INK_WIDTH };
      frame.call(recolor ? 'annotation.recolor' : 'annotation.press', tool, style);
    } else {
      frame.call('annotation.setTool', null);
    }
  }

  function stampSignature(strokes: number[][]) {
    frame.call('annotation.setStamp', { strokes });
    frame.call('annotation.setColor', rgbOf(SIGNATURE_INK.color));
    frame.call('annotation.setWidth', SIGNATURE_INK.width);
    frame.call('annotation.setTool', 'stamp');
  }

  async function insertPicture(file: File) {
    const shown = frame.current();
    try {
      const image = await pictureOf(file);
      if (frame.current() !== shown) return;
      frame.call('editing.insertImage', image);
      if (inFront()) frame.focus();
    } catch (e) {
      showAlert(
        e instanceof RangeError
          ? t('viewer.pictureTooLarge', { name: file.name })
          : t('viewer.notAPicture', { name: file.name }),
        'warn',
      );
    }
  }

  /*
    A save is a download: there is no file behind the document, only the bytes
    that were dropped on the page. It is written under the name it was opened
    as, so a browser that still has the original puts this one beside it - the
    page cannot overwrite anything, and should not look like it did.

    The installed app is the exception. If the browser gave it a handle to the
    file, `writeBytes` writes the save back to that file. If the browser
    refuses the write, the save is a download again, so the work is not lost.

    `Uint8Array<ArrayBuffer>` rather than the plain alias: the engine copies the
    save out of the wasm heap into a buffer of its own, and a `Blob` takes no
    view that might be over a shared one.
  */
  function saveBytes(bytes: Uint8Array<ArrayBuffer>, name: string, mime = currentMime) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    // Revoked on the next task rather than this one: Safari reads the url after
    // the click returns.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function writeBytes(bytes: Uint8Array<ArrayBuffer>, name: string) {
    if (currentHandle) {
      try {
        // The browser asks the user for write access on the first save.
        const writable = await currentHandle.createWritable();
        await writable.write(bytes);
        await writable.close();
        return;
      } catch {
        // Refused or failed: the download below still gives the user the file.
      }
    }
    saveBytes(bytes, name);
  }

  /*
    The round trip. What the visitor did in the frame comes out of it as the
    engine's own envelope - the operation log for an edit, the marks for a pdf
    - goes into the engine here, and the file the engine writes goes out as a
    download. The frame keeps what it holds either way, so a failure costs the
    visitor nothing but the file.

    Both envelopes are json strings and stay strings: the binding underneath is
    a `std::string`, and an object throws `BindingError` there. A plain text
    file takes the same calls.

    A sheet is recalculated before it is saved. `save()` would do that too,
    but only `recalculate()` names the formula cells it touched. The page
    computes its formula cells itself, so it already shows those results.
    The sheet is rendered again only if the recalculation names any cell, and
    the page left some cells stale or a sheet was removed: a formula that read
    it keeps its old result in the page. Otherwise the frame stays, with its
    scroll and its selection.
  */
  /*
    A new document in the installed app has no file yet. Its first save asks
    where to put it, as a "Save as" does, and every later save writes there.
    This must happen first in the click, because the browser opens its picker
    only shortly after a click.
  */
  const savePicker = saveInPlace ? (window as any).showSaveFilePicker : undefined;

  let choosing = false;
  /* `other`: not where the document is now. */
  async function chooseTarget(other = false) {
    if ((currentHandle && !other) || !savePicker) return true;
    if (choosing) return false;
    choosing = true;
    try {
      return await pickTarget(savePicker);
    } finally {
      choosing = false;
    }
  }

  async function pickTarget(savePicker: (options: object) => Promise<any>) {
    const ext = currentName.slice(currentName.lastIndexOf('.'));
    const doc = currentDoc;
    try {
      const picked = await savePicker.call(window, {
        suggestedName: currentName,
        types: [{ description: currentName.slice(currentName.lastIndexOf('.') + 1).toUpperCase(), accept: { [currentMime]: [ext] } }],
      });
      if (currentDoc !== doc) return false;
      currentHandle = picked;
    } catch (e: any) {
      // A cancel is no error: nothing was saved, and the changes stay.
      if (e?.name === 'AbortError') return false;
      // Any other refusal: the save is a download, as in a browser tab.
      if (currentDoc === doc) currentHandle = null;
      return true;
    }
    currentName = currentHandle!.name;
    showName();
    onDocument?.({ name: currentName, handle: currentHandle });
    await pane?.onPlaced(currentHandle!);
    return currentDoc === doc;
  }

  /*
    Whether a save changed cells the page does not show anew: ones it could not
    compute, and ones on another sheet than the edit. The page computes only
    the sheet that is edited.
  */
  function needsRender(ops: SheetOp[], recalc: any) {
    if (!recalc || !Object.values(recalc).some((cells: any) => cells.length)) return false;
    const sheets = new Set<number>();
    for (const { sheet } of [...ops, ...recalc.changed]) if (sheet !== undefined) sheets.add(sheet);
    return wentStale || sheets.size > 1 || ops.some((o) => o.op.endsWith('Sheet'));
  }

  /*
    Puts the edits of the page into the engine, and gives what they were. The
    page starts a new log: a second save must not apply them again, and what is
    typed from here on is for the next one.
  */
  async function applyPageEdits() {
    if (halfDone) throw halfDone;
    const doc = currentDoc;
    // A cell that is still open does not count as an edit, but it goes along.
    if (modeOn || editDirty) {
      const before = engineDirty;
      engineDirty ||= editDirty;
      try {
        await frame.askBridge('take');
      } catch (e) {
        if (!taken.length) engineDirty = before;
        console.warn(e);
        throw new Error(t('viewer.editsUnreadable'));
      }
      // The page counts them no more, and the save can fail.
      if (dirty()) keepSoon();
    }
    const ops: SheetOp[] = [];
    while (taken.length) {
      engineDirty = true;
      let kept: SheetOp[];
      try {
        kept = applyLog(doc, taken[0]);
      } catch (e: any) {
        if (/could not be taken back/.test(e?.message)) halfDone = e;
        throw e;
      }
      // Whole: a replay drops the same edits again, and gives the same ids.
      applied.push(taken[0]);
      ops.push(...kept);
      if (kept.length < JSON.parse(taken.shift()!).ops.length) {
        // What came after was made on a page that has the refused edits.
        taken.length = 0;
        dropped = behind = true;
      }
    }
    return ops;
  }

  /*
    Every change since `logBase`, in order: what the page handed over, and what
    it still has. It keeps the ids it was rendered with, so its logs fit the
    file as it was opened, and not as a save wrote it.
  */
  async function changes(): Promise<string[]> {
    for (;;) {
      const count = applied.length + taken.length;
      const log: string | null = modeOn || editDirty ? await frame.ask('editing.getOperations') : null;
      // A save can take the log over meanwhile. It would be in here twice.
      if (count === applied.length + taken.length) return [...applied, ...taken, ...(log ? [log] : [])];
    }
  }

  /* One save after the other: each starts with what the engine has. */
  let last: Promise<void> = Promise.resolve();
  /* `placed`: the place was asked for already. */
  async function saveDocument(placed = false) {
    const doc = currentDoc;
    if (!doc || (!placed && !(await chooseTarget())) || currentDoc !== doc) return;
    last = last.then(() => (currentDoc === doc ? writeDocument() : undefined)).catch((e) => console.warn(e));
    await last;
  }

  async function writeDocument() {
    const doc = currentDoc;
    showAlert(null);
    saveBtn.disabled = true;
    // The engine works synchronously, so the disabled button has to paint
    // before it starts.
    await nextFrame();

    try {
      if (canMark) {
        const payload = await frame.ask('annotation.getAnnotations');
        if (!payload) throw new Error(t('viewer.marksUnreadable'));
        const version = marksVersion;
        const bytes = currentDoc.annotate(payload);
        await writeBytes(bytes, currentName);
        if (currentDoc !== doc) return;
        marksSaved = true;
        marksDirty = marksVersion !== version;
        if (reopen) reopen.bytes = bytes;
        await wasSaved();
      } else {
        const ops = await applyPageEdits();
        const recalc = sheet ? currentDoc.recalculate() : null;
        behind ||= needsRender(ops, recalc);
        const bytes = encrypted ? currentDoc.save(savePassword ?? '') : currentDoc.save();
        await writeBytes(bytes, currentName);
        if (currentDoc !== doc) return;
        engineDirty = false;
        if (reopen) reopen.bytes = bytes;
        await wasSaved();
        // Not over something typed while the file was written.
        if (behind && !editDirty) await renderAgain();
        showUncomputed(recalc);
        // else the new page says it, once it is ready
        if (behind) showDropped();
      }
      discardArmed = false;
    } catch (e: any) {
      if (currentDoc !== doc) return;
      const detail = e?.message || e?.name || t('viewer.unknownError');
      showAlert(t('viewer.couldNotSave', { name: currentName, detail }));
    } finally {
      paintChrome();
    }
  }

  /* The file has the changes, so the checkpoint goes. What was typed while the
     file was written starts the next one. */
  async function wasSaved() {
    restored = false;
    autosave.forget();
    if (dirty()) keepSoon();
    const doc = currentDoc;
    const now = currentHandle ? await currentHandle.getFile().then(originOf, () => null) : null;
    if (currentDoc === doc) origin = now;
  }

  /* A save to another place, which the document then belongs to. */
  async function saveCopy() {
    if (await chooseTarget(true)) await saveDocument(true);
  }

  /*
    Checkpoints. The page's changes go into a second decode of the file in a
    worker, and the document that makes is kept in this browser. The user's
    file is written by a save alone. A document with a password is kept only
    as the engine encrypts it, so its raw changes are never written.
  */
  const maker = createMaker();
  const time = (at: number) =>
    new Date(at).toLocaleString(lang(), {
      timeStyle: 'short',
      ...(new Date(at).toDateString() === new Date().toDateString() ? {} : { dateStyle: 'medium' }),
    });

  const autosave = createAutosave({
    busy: () => frame.askBridge('busy').catch(() => true),
    async read() {
      const from = reopen;
      const edits = canMark ? [] : await changes();
      const done = applied.length;
      const marks: string | null = canMark ? await frame.ask('annotation.getAnnotations') : null;
      const position = await frame.ask('getPosition').catch(() => null);
      if (!from || from !== reopen || (canMark && !marks)) return null;
      return {
        job: {
          base: logBase,
          blank: from.blank,
          name: currentName,
          edits,
          done,
          marks,
          password: encrypted ? (savePassword ?? '') : null,
        },
        about: { name: currentName, kind: currentMime, handle: currentHandle, origin, position },
      };
    },
    async keep(id, { job, about }, time) {
      let made: Made;
      try {
        made = await maker.make(job);
      } catch (e) {
        // The next one gets a new engine: this one may be broken.
        maker.stop();
        if (job.password === null) {
          await storeLogs(id, job.name, time, job.marks === null ? job.edits : [job.marks]).catch(() => {});
        }
        throw e;
      }
      await storeCheckpoint({ ...about, id, time }, made.bytes);
      return made.whole;
    },
    drop: (id) => void dropCheckpoint(id),
    hold: holdCheckpoint,
    failed(since) {
      showAlert(t('viewer.changesNotKept', { time: time(since) }), 'error', [
        [t('viewer.saveCopy'), () => void saveCopy()],
      ]);
      saysNotKept = true;
    },
    works() {
      if (saysNotKept) showAlert(null);
    },
  });

  function keepSoon() {
    // Another change, so the next try to close says it again.
    discardArmed = false;
    if (!keepsChanges) return;
    if (dirty()) autosave.changed();
    else autosave.forget();
  }

  /* Opens a checkpoint as the document: not saved yet, and a save goes to the
     original. If the original changed since, a save asks for another place. */
  async function restore(kept: Checkpoint, now: Origin | null = null) {
    if (elsewhere) return elsewhere.restore(kept);
    if (keptId === kept.id || wouldDiscard()) return;
    keptId = kept.id;
    const mine = opening;
    /* A tab without a document goes, and one that has one stays as it is. */
    const stop = (message: string | null) => {
      keptId = null;
      if (currentDoc) showAlert(message);
      else return failed(message ?? '', '');
    };
    let handle: any = saveInPlace ? kept.handle : null;
    if (handle) {
      try {
        // The click is the gesture the browser needs for its prompt.
        if ((await handle.requestPermission?.({ mode: 'read' })) === 'denied') handle = null;
        else now = originOf(await handle.getFile());
      } catch {
        handle = null;
      }
    }
    // Another window can have it, since the list was painted.
    const free = await takeCheckpoint(kept.id);
    if (!free) return stop(null);
    // Closed meanwhile.
    if (mine !== opening) return free();
    const bytes = await checkpointBytes(kept.id);
    if (!bytes) {
      free();
      return stop(t('viewer.changesNotRestored'));
    }
    if (mine !== opening) return free();
    const changed = !sameOrigin(kept.origin, now);
    await openSafely(bytes, kept.name, changed ? null : handle, [], { kept: { ...kept, free } });
    if (changed && restored) sayChanged();
  }

  /*
    The file was opened again. If it changed on the disk, it loads again. With
    changes here too, they stay, and a save asks for another place.
  */
  async function lookAgain(file: File) {
    const doc = currentDoc;
    const handle = currentHandle;
    if (!doc || !handle || sameOrigin(origin, originOf(file))) return;
    const bytes = await file.arrayBuffer().catch(() => null);
    const position = await frame.ask('getPosition').catch(() => null);
    if (!bytes || currentDoc !== doc || currentHandle !== handle) return;
    if (!dirty() && (!canEdit || (await holdStill()))) {
      if (currentDoc !== doc) return;
      const mine = opening + 1;
      await openSafely(new Uint8Array(bytes), file.name, handle, parents, { file });
      if (mine === opening) positionOnReady = position;
      return;
    }
    if (currentDoc !== doc) return;
    detach();
  }

  function detach() {
    // An entry has no file of its own, but its archive has.
    for (const up of parents) up.handle = null;
    if (archive) archive.handle = null;
    if (!currentHandle) return;
    currentHandle = null;
    sayChanged();
  }

  function sayChanged() {
    showAlert(t('viewer.originalChanged', { name: currentName }), 'warn', [
      [t('viewer.saveCopy'), () => void saveCopy()],
    ]);
  }

  /* The checkpoints on the start screen. */
  async function paintKept() {
    if (!keptList || !keepsChanges) return;
    const all = await listCheckpoints();
    keptList.hidden = !all.length;
    keptList.replaceChildren(
      ...all.map((kept) => {
        const row = document.createElement('li');
        row.className = 'flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 text-left text-sm';
        const text = document.createElement('span');
        text.className = 'min-w-0 flex-1 basis-56';
        const name = document.createElement('span');
        name.className = 'block truncate font-medium';
        name.textContent = kept.name;
        const when = document.createElement('span');
        when.className = 'block text-xs text-on-surface-variant';
        when.textContent = t('viewer.changesKept', { time: time(kept.time) });
        text.append(name, when);
        const discard = actionButton([
          t('viewer.discard'),
          () => void discardCheckpoint(kept.id).then(paintKept),
        ]);
        row.append(text, actionButton([t('viewer.restore'), () => void restore(kept)]), discard);
        return row;
      }),
    );
  }

  /* The file that just opened has a checkpoint: with a handle, of the same
     file, and without one, of a file with this name. */
  async function offerKept(name: string, handle: FileSystemFileHandle | null) {
    const doc = currentDoc;
    for (const kept of await listCheckpoints()) {
      const same =
        handle && kept.handle ? await handle.isSameEntry(kept.handle).catch(() => false) : kept.name === name;
      if (!same || !kept.origin || currentDoc !== doc || dirty()) continue;
      showAlert(t('viewer.changesKept', { time: time(kept.time) }), 'warn', [
        [t('viewer.restore'), () => void restore(kept, origin)],
        [
          t('viewer.discard'),
          () => {
            void discardCheckpoint(kept.id);
            showAlert(null);
          },
        ],
      ]);
      return;
    }
  }

  /*
    True where the caller should stand down: changes nobody saved are about to
    be dropped, and this is the first time it was asked for. Saying so once and
    letting the second attempt through beats a modal - the page never blocks on
    a dialog - and beats losing the changes silently.
  */
  function wouldDiscard() {
    if (!dirty() || discardArmed) return false;
    discardArmed = true;
    showAlert(t('viewer.unsavedWarning'));
    return true;
  }

  /* The document goes out of sight, so a later try is a first one again. */
  function disarm() {
    if (!discardArmed) return;
    discardArmed = false;
    if (alertNote.textContent === t('viewer.unsavedWarning')) showAlert(null);
  }

  /* `leaves`: the page goes, not the document, so its checkpoint stays. */
  function teardown(leaves = false) {
    // One that did not get to the screen is still there to restore.
    if (leaves || restoring) autosave.leave();
    else autosave.forget();
    restoring = false;
    opening++;
    maker.stop();
    restored = false;
    keptId = null;
    origin = null;
    // A prompt that waits for a password belongs to the document that goes.
    passwordAnswer?.(null);
    passwordAnswer = null;
    encrypted = false;
    savePassword = null;
    modeOn = false;
    canEdit = false;
    canFormat = false;
    canMark = false;
    sheet = false;
    editOnReady = false;
    editDirty = false;
    canUndo = false;
    canRedo = false;
    marksDirty = false;
    marksSaved = false;
    armedTool = null;
    signToast.hidden = true;
    discardArmed = false;
    canFind = false;
    openGroup = null;
    selectedSize = null;
    paintSizeSteps();
    canRead = false;
    reading.stop();
    formatKeys = [];
    gestures = [];
    drawing = null;
    inserts = [];
    inTable = false;
    canArrange = false;
    canPresent = false;
    isDrawing = false;
    canPrint = false;
    mayPrint = true;
    donePrinting();
    slideShow.show(false);
    textSize.show(null);
    textSize.close();
    comment.close();
    signature.close();
    paintFont('');
    paintList({});
    slideLayouts = [];
    textBoxes = false;
    sheetEdits = false;
    sheetNames = [];
    pageIndex = 0;
    pagedKind = null;
    paged = false;
    pageCount = 0;
    reopen = null;
    logBase = null;
    applied = [];
    overviewKind = null;
    window.clearTimeout(overviewTimer);
    overview.close(false);
    positionOnReady = null;
    entryOnReady = null;
    engineDirty = false;
    taken = [];
    layoutSelect.replaceChildren();
    search.close();
    paintChrome();
    showAlert(null);
    showStale(0);
    wentStale = behind = dropped = false;
    halfDone = null;
    currentDoc?.close();
    currentDoc = null;
    currentHandle = null;
    archive = null;
    parents = [];
    upBtn.hidden = true;
    onDocument?.(null);
    frame.unmount();
    zoom.hide();
    cutNote.hidden = true;
  }

  function mountFrame(html: string) {
    frame.mount(html);
    // The old frame's print went with it.
    donePrinting();
  }

  /*
    A new frame for the open document, after a save changed what the file
    holds. The page's state goes with the old frame, so the new one goes to
    where the reader was, and the edit mode is turned on again, when it
    reports in. The zoom fits again.
  */
  async function renderAgain() {
    const doc = currentDoc;
    const position = await frame.ask('getPosition').catch(() => null);
    // Not over another document, nor over something typed meanwhile.
    if (currentDoc !== doc || editDirty) return;
    let html: string;
    try {
      html = currentDoc.render(0).html;
    } catch {
      // The file is saved already. The old frame stays, with its marks.
      return;
    }
    if (!(await holdStill()) || currentDoc !== doc) return;
    reading.stop();
    editOnReady = modeOn;
    positionOnReady = position;
    modeOn = false;
    drawing = null;
    inTable = false;
    editDirty = false;
    canUndo = false;
    canRedo = false;
    showStale(0);
    wentStale = behind = false;
    paintChrome();
    mountFrame(html);
  }

  /* Stops the input of a page without changes, for another to take its place.
     False where there are changes: they stay, and the page goes on. */
  async function holdStill() {
    const shown = frame.current();
    if (!shown) return false;
    const focused = document.activeElement === shown;
    shown.inert = true;
    const log = await frame.ask('editing.getOperations').catch(() => null);
    if (log && !JSON.parse(log).ops.length) return true;
    shown.inert = false;
    if (focused) shown.focus();
    return false;
  }

  /* The pages of a text document laid out so far, a moment after a turn. */
  let recountTimer: number | undefined;
  function recount() {
    window.clearTimeout(recountTimer);
    const shown = frame.current();
    recountTimer = window.setTimeout(async () => {
      const count = Number(await frame.ask('getPageCount').catch(() => 0));
      if (frame.current() !== shown || !count || count === pageCount) return;
      pageCount = count;
      paintChrome();
    }, 600);
  }

  /*
    Page by page, on or off, for this kind of document from now on. The engine
    lays the pages out when it opens the file, so the file opens again: from
    the bytes last saved, with the password that opened it, at the text size
    shown. The new frame goes to where the reader was: the page of a pdf, the
    line at the top of a text.
  */
  async function setPaged(on: boolean) {
    const kind = pagedKind;
    const from = reopen;
    if (!kind || !from || on === paged || modeOn || dirty() || pagedSwitching) return;
    pagedSwitching = true;
    paintChrome();
    try {
      await switchPaged(on, kind, from);
    } finally {
      pagedSwitching = false;
      paintChrome();
    }
  }

  async function switchPaged(on: boolean, kind: Paged, from: NonNullable<typeof reopen>) {
    const doc = currentDoc;
    const position = await frame.ask('getPosition').catch(() => null);
    if (currentDoc !== doc || modeOn || dirty()) return;
    const odr = await loadEngine();
    // The engine works synchronously, so the disabled button paints first.
    await nextFrame();
    if (currentDoc !== doc || modeOn || dirty()) return;
    const options = { ...from.options };
    if (on) layOutPages(odr, options);
    options.textScale = textSize.scale() ?? undefined;
    let next: any = null;
    let html: string;
    try {
      next = from.bytes ? odr.open(from.bytes, options) : odr.create(from.blank!, options);
      if (next.isPasswordEncrypted()) next.decrypt(savePassword ?? '');
      html = next.render(0).html;
    } catch (e: any) {
      next?.close();
      showAlert(t('viewer.couldNotOpen', { name: currentName }));
      return;
    }
    store(PAGED_KEYS[kind], on ? 'true' : null);
    currentDoc?.close();
    currentDoc = next;
    logBase = from.bytes;
    applied = [];
    dropPictures();
    paged = on;
    pageIndex = 0;
    pageCount = 0;
    // What was saved is in the file now, and the new frame starts clean.
    marksDirty = false;
    marksSaved = false;
    canUndo = false;
    canRedo = false;
    reading.stop();
    positionOnReady = position;
    paintChrome();
    mountFrame(html);
  }

  /* The frame prints itself; see the bridge. What was edited and not saved is
     in the frame, so it is printed too. */
  function print() {
    if (!canPrint || printing) return;
    if (!mayPrint) {
      showAlert(t('viewer.printRefused'), 'warn');
      return;
    }
    printing = true;
    // A browser names a print, and the pdf it saves one as, after the page.
    pageTitle = document.title;
    document.title = printTitle();
    paintChrome();
    frame.tellBridge({ type: 'print' });
  }

  const printTitle = () => currentName.replace(/\.[^.]+$/, '') || currentName;

  function donePrinting() {
    printing = false;
    // Another document that came to the front meanwhile has its own.
    if (pageTitle !== null && document.title === printTitle()) document.title = pageTitle;
    pageTitle = null;
  }

  /** What the bridge in the frame reports. */
  const onBridge: BridgeHandlers = {
    taken({ value }) {
      // Kept here and not by who asked: the page does not have them any more.
      if (JSON.parse(value).ops.length) taken.push(value);
      paintChrome();
    },
    focus: () => pane?.onTouch(),
    press() {
      pane?.onTouch();
      palette.close();
      sheetMenuPopup.close();
      overview.hideMenu();
      textSize.close();
    },
    table({ inside }) {
      inTable = inside === true;
      paintChrome();
    },
    escape() {
      const open = [sheetMenuPopup, palette, comment, search, textSize].find((part) => part.isOpen());
      if (open) open.close();
      else if (reading.isOpen()) reading.stop();
      else if (modeOn) setMode(false);
    },
    find() {
      if (canFind) search.open();
    },
    print,
    printed() {
      donePrinting();
      paintChrome();
    },
    // With Alt, the text size, where the document has one; the page zoom
    // otherwise, as the browser's own keys would.
    zoomKey({ what, text }) {
      const sizes = text === true && textSize.scale() !== null;
      if (what === 'fit') (sizes ? textSize.reset : zoom.fit)();
      else (sizes ? textSize : zoom).step(what === 'in' ? 1 : -1);
    },
    entry({ path, save, name }) {
      if (archive && typeof path === 'string' && path) {
        void openEntry(path, save === true, typeof name === 'string' ? name : '');
      }
    },
  };

  /*
    The document is there and says what it offers. The engine answered for the
    format and the document; the page answers for the markup it was given.
  */
  async function onReady(page: PageCapabilities) {
    const mounted = frame.current();
    const taken: EditGesture[] = page.editing?.editable === true ? page.editing.gestures : [];
    const [zoomed, shown, scale, layouts, count] = await Promise.all([
      frame.ask('getZoom').catch(() => 1),
      page.pages ? frame.ask('getPage').catch(() => 0) : 0,
      page.textScale ? frame.ask('getTextScale').catch(() => null) : null,
      taken.includes('insertSlide') ? frame.ask('editing.slideLayouts').catch(() => []) : [],
      paged ? frame.ask('getPageCount').catch(() => 0) : 0,
    ]);
    if (!mounted || frame.current() !== mounted) return;

    canEdit = canEdit && page.editing?.editable === true;
    gestures = taken;
    sheet = page.sheets === true;
    canFormat = canEdit && gestures.includes('format');
    formatKeys = canFormat ? page.editing!.formats : [];
    inserts = Object.keys(INSERTS).filter((what) => gestures.includes(INSERTS[what]));
    // A csv is one sheet and stays one.
    sheetEdits = gestures.includes('insertSheet');
    textBoxes = gestures.includes('insertTextBox');
    slideLayouts = layouts;
    paintLayouts();
    canMark = canMark && page.annotation === true;
    canArrange = canArrange && canMark;
    canPresent = canPresent && page.presentation === true;
    canPrint = true;
    canFind = page.search === true;
    canRead = page.readAloud === true;
    textSize.show(scale);
    pageIndex = Number(shown) || 0;
    pageCount = Number(count) || 0;
    // A frame rendered again after a save has lost the hits, so the search
    // runs again.
    if (canFind) search.again();
    else search.close();
    zoom.show(zoomed || 1);
    paintChrome();
    void paintOverview();
    if (editOnReady && canEdit) setMode(true);
    // after the mode, which takes the last message away
    showDropped();
    editOnReady = false;
    if (positionOnReady) frame.call('setPosition', positionOnReady);
    positionOnReady = null;
    if (entryOnReady !== null) {
      frame.focus();
      frame.tellBridge({ type: 'focusEntry', path: entryOnReady });
      entryOnReady = null;
    }
  }

  function takeSheetNames(names: unknown) {
    if (!Array.isArray(names) || !names.length) return;
    // The sheet that is read can be the one that went.
    if (names.length !== sheetNames.length) reading.stop();
    sheetNames = names.map(String);
    paintChrome();
    if (overviewKind === 'sheet') void paintOverview();
  }

  /** What the renderer in the frame reports. */
  const onPage: PageHandlers = {
    ready: (page) => void onReady(page),
    zoomChange: (detail) => zoom.show(detail.zoom || 1),
    textScaleChange: (scale) => textSize.show(scale || 1),
    editModeChange({ editing, reason, message }) {
      modeOn = editing === true;
      // The page puts the pen away with the mode.
      if (!modeOn) drawing = null;
      if (reason) showAlert(refusals()[reason] ?? message, 'warn');
      paintChrome();
    },
    editChange(detail) {
      editDirty = detail.dirty === true;
      canUndo = detail.canUndo === true;
      canRedo = detail.canRedo === true;
      // An undo can bring back a sheet, or take one.
      if (sheetEdits) frame.ask('editing.sheetNames').then(takeSheetNames, () => {});
      if (overviewKind === 'slide') overviewSoon();
      keepSoon();
      paintChrome();
    },
    pageChange({ page, count }) {
      // Only the sheet shown is read, so another tab ends the reading.
      if (sheet && pageIndex !== (page ?? 0)) reading.stop();
      pageIndex = page ?? 0;
      // A text document has more pages as the pagination lays them out,
      // a while after the turn.
      pageCount = count || pageCount;
      if (paged && pagedKind === 'text') recount();
      overview.setCurrent(picked ?? pageIndex);
      paintChrome();
    },
    editRefused: ({ reason, message }) =>
      showAlert(refusals()[reason] ?? message ?? t('viewer.refused'), 'warn'),
    annotationRefused: () => showAlert(t('viewer.refusedLastPage'), 'warn'),
    cellsStale: ({ cells }) => showStale(cells.length),
    selectionChange: paintSelection,
    searchChange: search.show,
    readAloud: reading.take,
    presentationChange: ({ running }) => slideShow.show(running),
    annotationChange(detail) {
      // `count` only says whether something is pending. After an erase it
      // can be 0 with an undo left.
      marksVersion++;
      marksDirty = marksSaved || detail.count > 0;
      canUndo = detail.canUndo === true;
      canRedo = detail.canRedo === true;
      void paintOverview();
      keepSoon();
      paintChrome();
    },
    annotationToolChange({ tool }) {
      armedTool = tool;
      paintChrome();
    },
    error: ({ code, message }) => console.warn(`renderer error ${code}: ${message}`),
  };
  frame.listen(onPage, onBridge);

  /* The layouts of the open presentation, in the order `insertSlide` counts
     them. The one picked stays picked while the document is open; a new one
     starts on Title and Content, where it has one. */
  function paintLayouts() {
    const picked = layoutSelect.value;
    layoutSelect.replaceChildren(
      ...slideLayouts.map((name, i) => {
        const option = document.createElement('option');
        option.value = String(i);
        option.textContent = name;
        return option;
      }),
    );
    const fallback = Math.max(0, slideLayouts.indexOf('Title and Content'));
    layoutSelect.value = picked && Number(picked) < slideLayouts.length ? picked : String(fallback);
  }

  /* `bytes` null opens a blank document of the type that `name` says.
     `trail` is the archives it comes from, the innermost last. */
  async function open(
    bytes: Uint8Array | null,
    name: string,
    handle: FileSystemFileHandle | null,
    trail: Opened[] = [],
    from: { file?: File; kept?: Checkpoint & { free: () => void } } = {},
  ) {
    teardown();
    autosave.opened();
    if (from.kept) {
      autosave.adopt(from.kept.id, from.kept.free);
      restoring = true;
    }
    currentHandle = saveInPlace ? handle : null;
    origin = from.kept?.origin ?? (from.file ? originOf(from.file) : null);
    keptId = from.kept?.id ?? null;
    parents = trail;
    setBusy(t('viewer.loadingRenderer'));

    const mine = opening;
    let odr;
    try {
      odr = await loadEngine();
    } catch (e: any) {
      if (mine !== opening) return;
      const detail = [e?.name, e?.message].filter(Boolean).join(': ');
      return failed(
        t('viewer.rendererFailed'),
        detail || t('viewer.checkConnection'),
      );
    }

    if (mine !== opening) return;
    setBusy(t('viewer.opening', { name }));
    await nextFrame();
    if (mine !== opening) return;

    const blank = bytes ? undefined : blankType(odr, name)?.fileType;
    /*
      Editable output carries an address on every run and the editor's script,
      which is markup nobody can use where the format cannot be written back
      out. So the type is looked up first, and only a format that can both
      edit and save is rendered for it. The mode still starts off: the pen is
      what turns it on, and only in the frame, so a phone does not raise its
      keyboard over a document being read.
    */
    let info = bytes ? detectedType(odr, bytes, name) : typeInfo(odr, blank);
    // An encrypted Office file does not say what is inside, so its name does
    // until the password opens it.
    if (info?.capabilities?.decrypt && !info.capabilities.translateHtml) info = typeNamed(odr, name) ?? info;
    currentName = name;

    // No width: the renderer's viewport script measures the frame it lands in
    // and refits on a resize, which a width guessed here could not follow.
    //
    // `pdfAnnotationMarkOnSelection`: an armed tool marks each selection as
    // it is made, which is what a touch screen needs, because there is no
    // button to press while a selection stands. `pdfEnforcePermissions`: a
    // pdf that refuses a copy refuses it here too.
    //
    // `textDocumentPagination`: the page breaks a text document into pages as
    // a word processor does, near the viewport as the reader scrolls, and
    // keeps them while they edit. `textDocumentMargin` is what shows while
    // pagination steps aside, for a search or a print: pages too.
    //
    // `lazyLayout`: the browser lays out only the lines, rows, pages and
    // slides near the viewport, so a long document shows its first frame
    // early. It is the default, but it is stated here because the search
    // strip exists for it: the find of the browser misses the rest.
    let editableFormat = false;
    let spreadsheet = false;
    const optionsFor = () => {
      editableFormat = Boolean(info?.capabilities?.edit && info?.capabilities?.save);
      spreadsheet = info?.documentType === odr.enums.DocumentType?.spreadsheet;
      currentMime = info?.mimeTypes?.[0] ?? 'application/octet-stream';
      const options: Record<string, unknown> = {
        lazyLayout: true,
        editable: editableFormat,
        spreadsheetCellLimit: SHEET_CELL_BUDGET,
        textDocumentMargin: true,
        textDocumentPagination: true,
        hostOrigin: location.origin,
        pdfAnnotationMarkOnSelection: true,
        pdfEnforcePermissions: true,
      };
      // A text document opens at the size the reader picked last, so it is laid
      // out once. Other formats have no text size and ignore it.
      const scale = keptScale();
      if (scale !== 1) options.textScale = scale;
      if (bytes) options.name = name;
      // A workbook shows one sheet at a time, under the tabs, as a spreadsheet
      // app does, rather than every sheet one below the other.
      const single = odr.enums.HtmlPageLayout?.single;
      if (spreadsheet && single !== undefined) options.pageLayout = single;
      reopen = { bytes, blank, options: { ...options } };
      logBase = bytes;
      // A renderer without the single layout has no pages to turn.
      pagedKind = single === undefined ? null : pagedKindOf(odr, info);
      paged = pagedKind !== null && keptPaged(pagedKind);
      if (paged) layOutPages(odr, options);
      return options;
    };

    try {
      const options = optionsFor();
      if (bytes) {
        currentDoc = odr.open(bytes, options);
      } else if (blank !== undefined) {
        currentDoc = odr.create(blank, options);
        // A blank page is there to be typed into.
        editOnReady = true;
      } else {
        throw new Error(t('viewer.cannotCreate'));
      }
    } catch (e) {
      const [msg, detail] = friendlyError(e, name);
      return failed(msg, detail);
    }

    /*
      Core decrypts ODF, Office (agile and standard encryption), the old
      binary Office formats and iWork. A wrong password throws `WrongPassword`,
      and the same document takes the next attempt. If the prompt gives null,
      or `currentDoc` changed, another open or a cancel already did the
      teardown, so this open stops and touches nothing.
    */
    let password: string | null = null;
    if (currentDoc.isPasswordEncrypted()) {
      const doc = currentDoc;
      encrypted = true;
      let wrong = false;
      for (;;) {
        password = await askPassword(name, wrong);
        if (password === null || currentDoc !== doc) return;
        setBusy(t('viewer.decrypting', { name }));
        await nextFrame();
        if (currentDoc !== doc) return;
        try {
          doc.decrypt(password);
          break;
        } catch (e: any) {
          if (e?.name !== 'WrongPassword') {
            const [msg, detail] = friendlyError(e, name);
            return failed(msg, detail);
          }
          wrong = true;
        }
      }
    }
    savePassword = password;
    // The name said something else than what is inside, so the file opens again
    // with the options for that.
    if (encrypted && currentDoc.fileType !== info?.fileType) {
      info = typeInfo(odr, currentDoc.fileType);
      currentDoc.close();
      currentDoc = odr.open(bytes!, optionsFor());
      currentDoc.decrypt(password);
    }
    if (from.kept && !sameKind(odr, from.kept.kind, info)) return failed(t('viewer.changesNotRestored'), '');
    const markableFormat = Boolean(info?.capabilities?.annotate);

    /*
      `capabilities()` answers for the format, the document for itself: a pdf
      whose cross-reference table had to be rebuilt takes no marks, and
      neither does a pdf whose permissions refuse a change to its
      annotations. Asking in a net turns a question that throws into the same
      honest thing: no pen.
    */
    // `isSavable(true)` asks for a save with the password. A format that has
    // none stays read only, so no save writes the document in the clear.
    canEdit =
      editableFormat &&
      answers(() => currentDoc.isEditable() && currentDoc.isSavable(encrypted));
    canMark =
      markableFormat &&
      answers(
        () =>
          currentDoc.isAnnotatable() && currentDoc.permissions()?.modifyAnnotations !== false,
      );
    // A pdf can refuse a change to its pages and still take marks. Either
    // permission lets a reader rearrange them.
    canArrange =
      canMark &&
      answers(() => {
        const allowed = currentDoc.permissions();
        return !allowed || allowed.assemble || allowed.modifyContents;
      });
    canPresent = info?.documentType === odr.enums.DocumentType?.presentation;
    const drawn = odr.enums.DocumentType?.drawing;
    isDrawing = drawn !== undefined && info?.documentType === drawn;
    overviewKind = markableFormat ? 'page' : canPresent ? 'slide' : spreadsheet ? 'sheet' : null;
    mayPrint =
      !markableFormat ||
      answers(() => {
        const allowed = currentDoc.permissions();
        return !allowed || allowed.print || allowed.printHighQuality;
      });
    paintChrome();

    // Instant on anything that is not a huge sheet, and on one that is (~2.2s
    // for the business register) it is work `render` does anyway and caches -
    // asking first costs ~10% of the total, and buys saying so before the wait
    // rather than after.
    showCut(currentDoc.listViews()[0]?.sheetCut);
    sheetNames = spreadsheet ? readSheetNames() : [];

    setBusy(t('viewer.rendering', { name }));
    await nextFrame();
    if (mine !== opening) return;

    // View 0 is the document itself. A spreadsheet's further views are its
    // other sheets, and what counts as one is the renderer's business, not
    // something worth reporting in a chrome bar that would only ever be
    // approximately right.
    let html: string;
    try {
      html = currentDoc.render(0).html;
    } catch (e) {
      const [msg, detail] = friendlyError(e, name);
      return failed(msg, detail);
    }

    showName();
    if (bytes && info?.category === odr.enums.FileCategory?.archive) archive = { bytes, name, handle };
    const up = parents.at(-1);
    upBtn.hidden = !up;
    if (up) {
      upBtn.title = t('viewer.backTo', { name: up.name });
      upBtn.setAttribute('aria-label', upBtn.title);
    }

    const { file, kept } = from;
    if (kept) {
      restoring = false;
      restored = true;
      positionOnReady = kept.position;
    }
    showResult(true);
    paintChrome();
    mountFrame(html);
    onDocument?.({ name, handle: currentHandle });
    if (keepsChanges && file) void offerKept(name, currentHandle);
  }

  /*
    An entry of the open archive, by its path in the archive: opened as the
    file itself, with the archive one step back, or saved as a download. An
    entry the engine cannot show stays in the list, so the error panel does
    not take the way back.
  */
  async function openEntry(path: string, save: boolean, label: string) {
    if (!archive) return;
    const inline = path.startsWith('data:');
    const name = inline ? label || 'download' : path.slice(path.lastIndexOf('/') + 1) || path;
    let entry: { bytes: Uint8Array; mimeType: string };
    try {
      entry = inline ? inlineEntry(path) : currentDoc.read(path);
    } catch (e: any) {
      showAlert(
        t('viewer.couldNotReadEntry', {
          name,
          archive: archive.name,
          detail: e?.message || e?.name || t('viewer.unknownError'),
        }),
      );
      return;
    }
    if (save) {
      saveBytes(new Uint8Array(entry.bytes), name, entry.mimeType || 'application/octet-stream');
      return;
    }
    const odr = await loadEngine();
    const info = detectedType(odr, entry.bytes, name);
    if (!info?.capabilities?.translateHtml) {
      showAlert(t('viewer.cannotShowEntry', { name }), 'warn');
      return;
    }
    await openSafely(entry.bytes, name, null, [...parents, { ...archive, entry: path }]);
  }

  /* Back to the archive the open document came from. */
  function openParent() {
    if (!parents.length || wouldDiscard()) return;
    void backToArchive();
  }

  /* Opens the archive the open document came from again, with the focus on
     the entry, and says `error` there. */
  async function backToArchive(error?: string) {
    const up = parents.at(-1);
    if (!up) return;
    await openSafely(up.bytes, up.name, up.handle, parents.slice(0, -1));
    if (!archive || archive.bytes !== up.bytes) return;
    entryOnReady = up.entry ?? null;
    if (error) showAlert(error);
  }

  /* A document that does not open says why on the idle panel. One from an
     archive goes back to the archive and says it there. */
  async function failed(message: string, detail: string) {
    if (parents.length) {
      await backToArchive(`${message} — ${detail}`);
      return;
    }
    if (restoring) {
      // The file of the user is not what is broken.
      console.warn(message, detail);
      message = t('viewer.changesNotRestored');
      detail = '';
    }
    if (pane) return pane.onFailed(message, detail);
    teardown();
    showResult(false);
    setIdle(message, detail, true);
    void paintKept();
  }

  function answers(question: () => boolean) {
    try {
      return question() === true;
    } catch {
      return false;
    }
  }

  /*
    `open` reports what it knows how to fail at - a format it will not open, a
    password, a render that gave up - and leaves anything else to throw. There
    is one net, and it says the true thing: this document did not open, here
    is why, and the panel is back.
  */
  async function openSafely(
    bytes: Uint8Array | null,
    name: string,
    handle: FileSystemFileHandle | null = null,
    trail: Opened[] = [],
    from: { file?: File; kept?: Checkpoint & { free: () => void } } = {},
  ) {
    const mine = opening + 1;
    try {
      await open(bytes, name, handle, trail, from);
    } catch (e: any) {
      if (mine !== opening) return;
      await failed(
        t('viewer.couldNotOpen', { name }),
        e?.message ? String(e.message) : t('viewer.viewerFailed'),
      );
    }
  }

  async function openFile(file: File, handle: FileSystemFileHandle | null = null) {
    if (elsewhere) return elsewhere.open((v) => v.openFile(file, handle), file.name, { file, handle });
    if (wouldDiscard()) return;
    scrollTarget?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    showResult(false);
    setBusy(t('viewer.reading', { name: file.name }));
    const mine = ++opening;
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch (e: any) {
      // A folder, which a drop hands over as a file, or a file that is gone.
      if (mine === opening) await failed(t('viewer.couldNotRead', { name: file.name }), e?.message ?? '');
      return;
    }
    if (mine === opening) await openSafely(bytes, file.name, handle, [], { file });
  }

  /*
    With `saveInPlace`, the pick uses the file picker of the browser where one
    exists, because only that picker gives a handle that a save can write to.
    The `<input>` stays the fallback for every other browser.
  */
  const openPicker = saveInPlace ? (window as any).showOpenFilePicker : undefined;
  async function pick() {
    if (!openPicker) {
      fileInput.click();
      return;
    }
    let handles: FileSystemFileHandle[];
    try {
      handles = await openPicker.call(window, { multiple: Boolean(elsewhere) });
    } catch (e: any) {
      // A cancelled pick is an `AbortError` and needs no message.
      if (e?.name !== 'AbortError') fileInput.click();
      return;
    }
    for (const handle of handles) void openFile(await handle.getFile(), handle);
  }
  pickBtn.addEventListener('click', () => void pick());
  // Where one document shows at a time, one file at a time.
  fileInput.multiple = Boolean(elsewhere);
  fileInput.addEventListener('change', () => {
    for (const file of [...(fileInput.files ?? [])]) void openFile(file);
    fileInput.value = '';
  });

  /* One sample per format, each chip naming its file. */
  for (const btn of sampleBtns) {
    btn.addEventListener('click', async () => {
      if (wouldDiscard()) return;
      const path = btn.dataset.viewerSample ?? '';
      const name = path.slice(path.lastIndexOf('/') + 1) || 'sample';
      setBusy(t('viewer.fetching', { name }));
      const mine = ++opening;

      // Only the fetch is inside this: opening the bytes can fail for reasons
      // that have nothing to do with the network, and saying "could not be
      // fetched" about one of those sends the visitor to look at their wifi.
      let bytes: Uint8Array;
      try {
        const response = await fetch(path);
        if (!response.ok) throw new Error(String(response.status));
        bytes = new Uint8Array(await response.arrayBuffer());
      } catch {
        if (mine === opening) setIdle(t('viewer.sampleFailed'), t('viewer.checkConnection'), true);
        return;
      }

      // Not over a file that was opened meanwhile.
      if (mine === opening) await openSafely(bytes, name);
    });
  }

  /* A blank document of a type the engine can make, named for the
     download a save gives. Nothing to fetch, so it opens straight away. */
  async function openBlank(name: string) {
    if (elsewhere) return elsewhere.open((v) => v.openBlank(name), name);
    if (!wouldDiscard()) await openSafely(null, name);
  }
  for (const btn of blankBtns) {
    btn.addEventListener('click', () => void openBlank(`${t('viewer.untitled')}.${btn.dataset.viewerBlank}`));
  }

  passwordForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const answer = passwordAnswer;
    passwordAnswer = null;
    const value = passwordInput.value;
    passwordInput.value = '';
    answer?.(value);
  });

  function cancelPassword() {
    if (parents.length) {
      void backToArchive();
      return;
    }
    if (pane) return pane.onFailed();
    teardown();
    setIdle(idleTitle, idleHint);
    void paintKept();
  }

  passwordCancelBtn.addEventListener('click', cancelPassword);
  passwordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cancelPassword();
  });

  upBtn.addEventListener('click', openParent);

  resetBtn.addEventListener('click', () => {
    if (pane) return pane.onClose();
    if (wouldDiscard()) return;
    // `teardown` drops the frame along with the document.
    teardown();
    showResult(false);
    setIdle(idleTitle, idleHint);
    void paintKept();
  });

  /* The full-screen page opens empty: a navigation drops the wasm heap the
     document lives in, so there is nothing to hand over. Saying so beats a
     visitor watching their document disappear. */
  for (const link of expandLinks) {
    link.title = t('viewer.expandEmpty');
  }

  /* Dropping anywhere on the page works; the zone is what lights up. A counter,
     because dragleave also fires when the pointer crosses a child element. */
  function takeDrops() {
    let dragDepth = 0;

    function highlight(on: boolean) {
      zone.classList.toggle('border-dashed', !on);
      for (const c of DROP_ACTIVE) zone.classList.toggle(c, on);
    }

    window.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      if (++dragDepth === 1) highlight(true);
    }, { signal });
    window.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    }, { signal });
    window.addEventListener('dragleave', () => {
      if (--dragDepth <= 0) {
        dragDepth = 0;
        highlight(false);
      }
    }, { signal });
    window.addEventListener('drop', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepth = 0;
      highlight(false);
      const files = [...e.dataTransfer.files];
      const items = [...e.dataTransfer.items].filter((item) => item.kind === 'file');
      files.slice(0, elsewhere ? files.length : 1).forEach((file, i) => {
        /* A drop can give a handle too, in Chromium. The call must happen during
           the event, because the data of the drop is gone after it. */
        const asHandle = saveInPlace ? (items[i] as any)?.getAsFileSystemHandle : undefined;
        if (!asHandle) {
          void openFile(file);
          return;
        }
        const pending: Promise<any> = asHandle.call(items[i]);
        void pending
          .then((h) => (h?.kind === 'file' ? openFile(file, h) : openFile(file)))
          .catch(() => openFile(file));
      });
    }, { signal });
  }
  // Of several panes, the start screen takes them.
  if (!pane) takeDrops();

  // The markup has the words of the demo; a page can ask for its own.
  status.textContent = idleTitle;
  hint.textContent = idleHint;
  void paintKept();

  penBtn.addEventListener('click', () => setMode(!modeOn));
  saveBtn.addEventListener('click', () => void saveDocument());

  /*
    A button in the strip must not take the focus from the frame: the
    selection it acts on lives there, and a click that moved the focus would
    still find it, but the typing after it would land nowhere. Cancelling the
    mousedown keeps the caret where it is - on touch too, through the mouse
    events a tap synthesises.
  */
  keepFocus(
    ...styleBtns,
    highlightBtn,
    fillBtn,
    textColorBtn,
    ...paletteOpenBtns,
    ...sizeStepBtns,
    ...groupBtns,
    backBtn,
    ...alignBtns,
    ...structureBtns,
    ...slideBtns,
    sheetNewBtn,
    sheetMoreBtn,
    ...sheetMoveBtns,
    sheetDeleteBtn,
    ...drawBtns,
    ...toolBtns,
    ...indentBtns,
    restartBtn,
    ...insertBtns,
    ...overviewOpenBtns,
    saveBtn,
    ...undoBtns,
    ...redoBtns,
  );
  for (const b of styleBtns) {
    b.addEventListener('click', () => frame.call('editing.toggle', b.dataset.viewerStyle as ToggleProperty));
  }
  fontSelect.addEventListener('change', () => {
    if (fontSelect.value) format({ font: fontSelect.value });
  });
  // An item of a list moves by a level, any other paragraph by half an inch.
  for (const b of indentBtns) {
    b.addEventListener('click', () => frame.call('editing.shiftIndent', Number(b.dataset.viewerIndent) < 0));
  }

  /* The pen stays on until it is pressed again. The page does not say which
     tool is armed, so it is asked after each press. */
  async function arm(tool: 'pen' | 'eraser' | null) {
    if (tool === 'pen') frame.call('editing.setPen', { color: penColorInput.value, width: `${INK_WIDTH}pt` });
    frame.call('editing.setTool', tool);
    drawing = await frame.ask('editing.getTool').catch(() => null);
    paintChrome();
  }
  for (const b of drawBtns) {
    const tool = b.dataset.viewerDraw as 'pen' | 'eraser';
    b.addEventListener('click', () => frame.inTurn(() => arm(drawing === tool ? null : tool)));
  }
  labelSelect.addEventListener('change', () => {
    if (labelSelect.value) format({ listLabel: JSON.parse(labelSelect.value) });
  });
  // A second press lets the item count on from the list before it.
  restartBtn.addEventListener('click', () => {
    const on = restartBtn.getAttribute('aria-pressed') === 'true';
    format({ listStart: on ? null : 1 });
  });

  /* Runs `insert` if the text has a caret to put something at. If not, the pen
     goes down, as it takes the caret away, and a message asks for one. A slide
     and a drawing take a picture without a caret. */
  async function atTheCaret(insert: () => void, what?: string) {
    const free = gestures.includes('insertSlide') || (isDrawing && what === 'picture');
    if (!free && !(await frame.askBridge('hasCaret'))) {
      if (drawing) await arm(null);
      showAlert(t('viewer.insertNeedsCursor'), 'warn');
      return;
    }
    insert();
  }

  for (const b of insertBtns) {
    b.addEventListener('click', () => {
      const what = b.dataset.viewerInsert;
      if (what === 'comment' && comment.isOpen()) {
        comment.close();
        return;
      }
      frame.inTurn(() =>
        atTheCaret(() => {
          if (what === 'picture') imageInput.click();
          else if (what === 'comment') comment.open();
          else frame.call('editing.insertTable', { rows: 3, columns: 3 });
        }, what),
      );
    });
  }
  imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    imageInput.value = '';
    if (file) void insertPicture(file);
  });
  /*
    The overview shows the pages, slides or sheets as they are with the edits
    so far. Its pictures come from a second decode of the file, so the frame
    of the document has nothing to do with them.
  */
  const OVERVIEW_WORDS = {
    page: {
      title: () => t('viewer.pages'),
      options: () => t('viewer.pageOptions'),
      one: (page: string) => t('viewer.pageNumber', { page }),
      acts: { turn: 'viewer.turnPage', new: 'viewer.blankPage', up: 'viewer.movePageUp', down: 'viewer.movePageDown', delete: 'viewer.deletePage' },
    },
    slide: {
      title: () => t('viewer.slides'),
      options: () => t('viewer.slideOptions'),
      one: (page: string) => t('viewer.slideNumber', { page }),
      acts: { turn: null, new: 'viewer.newSlide', up: 'viewer.moveSlideUp', down: 'viewer.moveSlideDown', delete: 'viewer.deleteSlide' },
    },
    sheet: {
      title: () => t('viewer.sheets'),
      options: () => t('viewer.sheetMenu'),
      one: (page: string) => page,
      acts: { turn: null, new: 'viewer.newSheet', up: 'viewer.moveSheetLeft', down: 'viewer.moveSheetRight', delete: 'viewer.deleteSheet' },
    },
  } as const;

  /** Whether the overview offers changes now. */
  function arranges() {
    if (!modeOn) return false;
    if (overviewKind === 'page') return canMark && canArrange;
    if (overviewKind === 'slide') return canEdit && slideLayouts.length > 0;
    return overviewKind === 'sheet' && canEdit && sheetEdits;
  }

  const overview = createOverview(root, signal, {
    label: (i) => (overviewKind ? OVERVIEW_WORDS[overviewKind].one(num(i + 1)) : ''),
    picture: async (i) => {
      const view = pictures?.views[i];
      return view ? pageMarkup(pictures!.doc.render(view.index).html) : '';
    },
    go: (i) => {
      // Over the document, a part is picked first where it can be changed.
      const picks = arranges() && i !== (picked ?? pageIndex);
      picked = overview.covers() ? i : null;
      frame.call('setPage', i);
      overview.setCurrent(i, false);
      if (overview.covers() && !picks) {
        overview.close(false);
        frame.focus();
      }
    },
    change: (what, i) => frame.inTurn(() => changePart(what, i)),
    move: (from, to) => frame.inTurn(() => movePart(from, to)),
    opened: (on) => {
      picked = null;
      for (const b of overviewOpenBtns) b.setAttribute('aria-expanded', String(on));
      if (on) void paintOverview();
      else {
        // Also the decode that is still under way.
        overviewTurn++;
        dropPictures();
      }
    },
  });

  function toggleOverview(from: HTMLElement) {
    if (overview.isOpen()) overview.close();
    else if (overviewKind) overview.open(from);
  }
  for (const b of overviewOpenBtns) b.addEventListener('click', () => toggleOverview(b));

  let pictures: { doc: any; views: any[] } | null = null;
  function dropPictures() {
    pictures?.doc.close();
    pictures = null;
  }

  /* A page alone, in the size of a picture. Its frame runs no script. */
  const pageMarkup = (html: string) =>
    `<!doctype html><style>html,body{margin:0;overflow:hidden}</style>${html.replace(/<script[\s\S]*?<\/script>/g, '')}`;

  async function takePictures(logs: string[]) {
    const from = reopen;
    if (!from) return;
    const odr = await loadEngine();
    if (reopen !== from || !overview.isOpen()) return;
    const { hostOrigin, pageLayout, textScale, ...options } = from.options;
    Object.assign(options, {
      editable: false,
      lazyLayout: false,
      fragment: true,
      pageBorders: false,
      viewportWidth: PICTURE_WIDTH,
    });
    const doc = logBase ? odr.open(logBase, options) : odr.create(from.blank!, options);
    try {
      if (doc.isPasswordEncrypted()) doc.decrypt(savePassword ?? '');
      for (const log of logs) applyLog(doc, log);
      const views = doc.listViews().slice(1);
      dropPictures();
      pictures = { doc, views };
    } catch (e) {
      doc.close();
      throw e;
    }
  }

  let overviewTurn = 0;
  /** The part picked in an overview that covers the document. */
  let picked: number | null = null;
  /** What the parts shown have their pictures from. */
  let painted: unknown = null;
  let overviewTimer: number | undefined;
  /** The overview again, once the typing pauses. */
  function overviewSoon() {
    if (!overview.isOpen()) return;
    window.clearTimeout(overviewTimer);
    overviewTimer = window.setTimeout(() => void paintOverview(), 400);
  }

  async function paintOverview() {
    window.clearTimeout(overviewTimer);
    const kind = overviewKind;
    if (!kind || !overview.isOpen()) return;
    const mine = ++overviewTurn;
    const words = OVERVIEW_WORDS[kind];
    overviewTitle.textContent = words.title();
    for (const b of partBtns) {
      const key = words.acts[b.dataset.viewerPart as Change];
      b.hidden = key === null;
      if (key) b.querySelector('span')!.textContent = t(key);
    }
    let parts: Part[] = [];
    if (kind === 'sheet') {
      parts = sheetNames.map((name, i) => ({ key: `${i}`, name, picture: null, width: 1, height: 1, turn: 0, own: true }));
    } else {
      try {
        if (kind === 'slide') await takePictures(await changes());
        else if (!pictures) await takePictures([]);
      } catch (e) {
        // Without pictures, the numbers still lead there.
        console.warn(e);
      }
      const views = pictures?.views ?? [];
      const size = (i: number) => ({
        width: views[i]?.pageSize?.width || 3,
        height: views[i]?.pageSize?.height || (kind === 'slide' ? 2 : 4),
      });
      if (kind === 'slide') {
        const count = views.length || (await frame.ask('getPageCount').catch(() => 0));
        parts = Array.from({ length: count }, (_, i) => ({ key: `${i}`, picture: i, ...size(i), turn: 0, own: true }));
      } else {
        const pages: { page?: number; rotate?: number }[] = canMark
          ? await frame.ask('annotation.getPages').catch(() => [])
          : views.map((_, page) => ({ page }));
        let blanks = 0;
        let last = size(0);
        parts = pages.map(({ page, rotate }) => {
          // A blank page has the size of the one before it.
          if (page !== undefined) last = size(page);
          return {
            key: page === undefined ? `blank${blanks++}` : `${page}`,
            picture: page ?? null,
            ...last,
            turn: rotate ?? 0,
            own: page !== undefined,
          };
        });
      }
    }
    if (mine !== overviewTurn || kind !== overviewKind) return;
    overview.setOptions(words.options());
    overview.update(parts, pictures !== painted);
    painted = pictures;
    // A delete or an undo can take the last ones away.
    if (picked !== null) picked = Math.max(0, Math.min(picked, parts.length - 1));
    overview.setCurrent(picked ?? Math.min(pageIndex, parts.length - 1));
  }

  /* One part, one undo. */
  async function changePart(what: Change, at: number) {
    if (what === 'up' || what === 'down') return movePart(at, what === 'up' ? at - 1 : at + 1);
    let to = at;
    if (overviewKind === 'page') {
      if (what === 'turn') frame.call('annotation.rotatePage', at);
      else if (what === 'new') frame.call('annotation.insertPage', (to = at + 1));
      else if (await frame.ask('annotation.removePage', at)) {
        // Which one went is not always plain to see.
        showAlert(t('viewer.pageDeleted', { page: num(at + 1) }), 'warn');
      }
    } else if (overviewKind === 'slide') {
      if (what === 'new') frame.call('editing.insertSlide', { layout: Number(layoutSelect.value) || 0, index: (to = at + 1) });
      else frame.call('editing.removeSlide', { page: at });
    } else if (what === 'new') frame.call('editing.insertSheet', { index: (to = at + 1) });
    else frame.call('editing.removeSheet', { sheet: at });
    if (what === 'delete') {
      if (picked !== null) picked = at;
      void paintOverview();
    } else follow(to);
  }

  async function movePart(from: number, to: number) {
    if (overviewKind === 'page') frame.call('annotation.movePage', from, to);
    else if (overviewKind === 'slide') frame.call('editing.moveSlide', { page: from, index: to });
    else frame.call('editing.moveSheet', { sheet: from, index: to });
    follow(to);
  }

  function follow(to: number) {
    frame.call('setPage', to);
    pageIndex = to;
    if (picked !== null) picked = to;
    void paintOverview();
  }

  const stampBtn = toolBtns.find((b) => b.dataset.viewerTool === 'stamp');
  if (stampBtn) signature.onClose(onLongPress(stampBtn, signature.open, signature.isOpen));

  pagedBtn.addEventListener('click', () => void setPaged(!paged));
  for (const b of pageStepBtns) {
    // The focus stays in the document, for its keys to turn on.
    keepFocus(b);
    b.addEventListener('click', () => frame.call('setPage', pageIndex + Number(b.dataset.viewerPageStep)));
  }
  // On a sheet, a second press sets the cells back to the alignment of their
  // value: text to the start, a number or a date to the right.
  for (const b of alignBtns) {
    b.addEventListener('click', () => {
      const off = sheet && b.getAttribute('aria-pressed') === 'true';
      format({ align: off ? null : (b.dataset.viewerAlign as Alignment) });
    });
  }
  /* The rows and columns of a sheet, at the selected cells. */
  const SHEET_EDITS: Record<string, (where?: string) => void> = {
    insertRows: (where) => frame.call('editing.insertRows', where as 'above' | 'below'),
    deleteRows: () => frame.call('editing.deleteRows'),
    insertColumns: (where) => frame.call('editing.insertColumns', where as 'left' | 'right'),
    deleteColumns: () => frame.call('editing.deleteColumns'),
  };
  /* The same of the table of a text, at the cell of the caret. */
  const TABLE_EDITS: Record<string, (request: InsertTableLinesRequest) => void> = {
    insertRows: (request) => frame.call('editing.insertTableRow', request),
    deleteRows: () => frame.call('editing.removeTableRow'),
    insertColumns: (request) => frame.call('editing.insertTableColumn', request),
    deleteColumns: () => frame.call('editing.removeTableColumn'),
    removeTable: () => frame.call('editing.removeTable'),
  };
  for (const b of structureBtns) {
    b.addEventListener('click', () => {
      const edit = b.dataset.viewerStructureCall ?? '';
      const where = b.dataset.viewerStructureWhere;
      if (sheet) SHEET_EDITS[edit](where);
      else TABLE_EDITS[edit]({ after: where === 'below' || where === 'right' });
    });
  }

  /* The page takes the slide the caret is in, or else the one shown. */
  async function moveSlide(by: number) {
    const [at, count] = await Promise.all([frame.ask('editing.currentSlide'), frame.ask('getPageCount')]);
    // Past either end is no move, and no refusal either.
    if (at !== null && at + by >= 0 && at + by < count) frame.call('editing.moveSlide', { by });
  }
  for (const b of slideBtns) {
    b.addEventListener('click', () => {
      const edit = b.dataset.viewerSlideCall;
      if (edit === 'moveSlide') frame.inTurn(() => moveSlide(Number(b.dataset.viewerSlideStep) || 0));
      else if (edit === 'insertSlide') frame.call('editing.insertSlide', { layout: Number(layoutSelect.value) || 0 });
      else if (edit === 'removeSlide') frame.call('editing.removeSlide', {});
      else frame.call('editing.insertTextBox', {});
    });
  }

  async function moveSheet(step: number) {
    const to = ((await frame.ask('getPage')) ?? 0) + step;
    if (to >= 0 && to < sheetNames.length) frame.call('editing.moveSheet', { index: to });
  }
  sheetNewBtn.addEventListener('click', () => frame.call('editing.insertSheet', {}));
  sheetMoreBtn.addEventListener('click', (e) => {
    if (sheetMenuPopup.isOpen()) sheetMenuPopup.close();
    else openSheetMenu(sheetMoreBtn, byKeyboard(e));
  });
  for (const b of sheetMoveBtns) {
    b.addEventListener('click', () => {
      sheetMenuPopup.close();
      frame.inTurn(() => moveSheet(Number(b.dataset.viewerSheetMove)));
    });
  }
  sheetDeleteBtn.addEventListener('click', () => {
    sheetMenuPopup.close();
    frame.call('editing.removeSheet', {});
  });
  sizeSelect.addEventListener('change', () => {
    if (sizeSelect.value) format({ size: sizeSelect.value });
  });
  for (const b of sizeStepBtns) {
    b.addEventListener('click', () => stepSize(Number(b.dataset.viewerSizeStep)));
  }
  for (const b of groupBtns) {
    b.addEventListener('click', (e) => openStripGroup(b.dataset.viewerGroup ?? null, byKeyboard(e)));
  }
  backBtn.addEventListener('click', (e) => openStripGroup(null, byKeyboard(e)));
  new ResizeObserver(() => layoutStrip()).observe(tools);

  /*
    A tool button: with text selected in the frame it marks that selection
    once and leaves no tool armed; pressed while armed it disarms; otherwise it
    arms. The frame decides, because only it can see the selection: the
    annotator's `press` does it, and the page reports what is armed.
  */
  for (const b of toolBtns) {
    b.addEventListener('click', () => sendTool(b.dataset.viewerTool as AnnotationTool));
  }

  /*
    The colour tools of a document. A press puts the colour of the tool's bar
    on the selection, or the word at the caret; the highlight and the fill
    take theirs off again where the selection has them. Where the text colour
    would show no change its press opens the palette: before one is picked, as
    the bar starts near black, and on text that has it. The arrow opens the
    palette, whose Other color... is the browser's picker in the input.
  */
  const colourTools: Record<string, { input: HTMLInputElement; bar: HTMLElement; none?: string }> = {
    color: { input: colorInput, bar: colorBar, none: t('viewer.automatic') },
    highlight: { input: highlightColorInput, bar: highlightBar, none: t('viewer.noHighlight') },
    fill: { input: fillColorInput, bar: fillBar, none: t('viewer.noFill') },
    pen: { input: penColorInput, bar: penBar },
  };
  // A mark of a pdf always has a colour, and so has the pen.
  for (const input of toolColors) {
    const tool = input.dataset.viewerToolColor ?? '';
    const bar = toolBars.find((b) => b.dataset.viewerToolBar === tool);
    if (bar) colourTools[`mark:${tool}`] = { input, bar };
  }
  /** The tool an arrow is for: a pdf has a highlight of its own. */
  function toolOf(b: HTMLElement) {
    const name = b.dataset.viewerPaletteOpen ?? '';
    return b.closest('[data-viewer-mark]') ? `mark:${name}` : name;
  }

  const paintBars = () => {
    for (const { input, bar } of Object.values(colourTools)) bar.style.background = input.value;
  };
  paintBars();

  function applyColour(tool: string, hex: string | null) {
    if (hex) {
      colourTools[tool].input.value = hex;
      rememberColour(hex);
      paintBars();
      if (tool === 'color') textColourPicked = true;
    }
    if (tool.startsWith('mark:')) sendTool(tool.slice(5) as AnnotationTool, true);
    // The pen takes the colour at once, and a colour picked for it arms it.
    else if (tool === 'pen') frame.inTurn(() => arm('pen'));
    else format({ [tool]: hex });
  }

  /** The text colour of the selection, null where it has several. */
  let selectedColor: string | null = null;
  let textColourPicked = false;

  textColorBtn.addEventListener('click', (e) => {
    const hex = colorInput.value;
    const arrow = paletteOpenBtns.find((b) => b.dataset.viewerPaletteOpen === 'color');
    if (arrow && (!textColourPicked || hex === selectedColor)) {
      openPalette('color', arrow, byKeyboard(e));
    } else {
      palette.close();
      applyColour('color', hex);
    }
  });
  // the highlight and the fill come off where the selection has them
  for (const [b, tool] of [
    [highlightBtn, 'highlight'],
    [fillBtn, 'fill'],
  ] as const) {
    b.addEventListener('click', () =>
      applyColour(tool, b.getAttribute('aria-pressed') === 'true' ? null : colourTools[tool].input.value),
    );
  }
  for (const [tool, { input }] of Object.entries(colourTools)) {
    input.addEventListener('change', () => applyColour(tool, input.value));
  }
  for (const b of paletteOpenBtns) {
    b.addEventListener('click', (e) => openPalette(toolOf(b), b, byKeyboard(e)));
  }

  function openPalette(tool: string, from: HTMLElement, focus: boolean) {
    const { input, none } = colourTools[tool];
    const other = () => ('showPicker' in input ? input.showPicker() : (input as HTMLInputElement).click());
    palette.open(from, { none, pick: (hex) => applyColour(tool, hex), other }, focus);
  }

  for (const b of undoBtns) b.addEventListener('click', () => frame.call(canMark ? 'annotation.undo' : 'editing.undo'));
  for (const b of redoBtns) b.addEventListener('click', () => frame.call(canMark ? 'annotation.redo' : 'editing.redo'));

  printBtn.addEventListener('click', print);
  // Where the viewer is the whole page, a print of the page is meant for the
  // document. On the homepage it is not, unless the document has the focus.
  if (!scrollTarget) {
    document.addEventListener('keydown', (e) => {
      if (pane?.isActive() === false || !canPrint || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'p') return;
      e.preventDefault();
      print();
    }, { signal });
  }

  reading.readVoices();

  window.addEventListener('pagehide', () => teardown(true), { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) autosave.now();
  }, { signal });
  // A checkpoint takes a moment, so a close right after a change asks.
  window.addEventListener('beforeunload', (event) => {
    if (!autosave.pending()) return;
    autosave.now();
    event.preventDefault();
  }, { signal });

  return {
    openFile,
    wouldDiscard,
    openBlank,
    restore,
    pick: () => void pick(),
    fail: (message, detail) => setIdle(message, detail, true),
    warn(message) {
      if (alertNote.querySelector('button')) return false;
      showAlert(message, 'warn');
      return true;
    },
    refresh: () => {
      setIdle(idleTitle, idleHint);
      void paintKept();
    },
    lookAgain,
    detach,
    // An entry stands for its archive.
    state: () => ({ handle: currentHandle ?? parents[0]?.handle ?? null, origin, kept: keptId }),
    leave() {
      signature.close();
      slideShow.end();
      palette.close();
      textSize.close();
      sheetMenuPopup.close();
      reading.stop();
      disarm();
      autosave.now();
    },
    dispose() {
      teardown();
      life.abort();
      overview.stop();
    },
  };
}
