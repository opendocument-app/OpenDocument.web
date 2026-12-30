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
import bridgeSource from './frame-bridge.js?raw';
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
import { createReader } from './read-aloud';
import type { PaneEvents, Shell } from './shell';
import { lang, num, t } from './strings';
import { applyLog, type SheetOp } from './apply-log';

/*
  The renderer is ~2.2 MB gzipped, so it is never part of the page load: the
  first drop, pick or sample click pulls it in. It is served from `/odr/`
  rather than bundled - the emscripten glue resolves its `.wasm` sibling from
  `import.meta.url`, which survives being copied into `public/` untouched but
  not being run through a bundler.

  Under the version, because that same sibling resolution is what makes one
  stable path dangerous: the three files are three cache entries on their own
  clocks, and a visitor holding yesterday's glue beside today's wasm is a
  broken renderer rather than an old one. A versioned directory is a set of
  urls nothing has cached, so a release lands with the page that names it.
*/
const ODR_ENTRY = `/odr/${__ODR_VERSION__}/index.js`;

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

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.25;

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

/* A signature is thinner than a drawing, and the blue of a ballpoint, so it
   looks signed on a printout and not printed. The apps use the same ink. */
const SIGNATURE = { color: '#0d3773', width: 1.5 };

/* The sizes of the text for reading, the same ten in every app. The size the
   reader picks is kept in this browser, for every text document. */
const SCALE_STEPS = [0.75, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5, 3];
const SCALE_KEY = 'odr-text-scale';

/* The size the next text document opens at: the one picked last, or 100%. */
function keptScale(): number {
  try {
    const kept = Number(localStorage.getItem(SCALE_KEY));
    return SCALE_STEPS.includes(kept) ? kept : 1;
  } catch {
    return 1;
  }
}

/* The step next to `scale`, smaller or larger, or null past the last one. A
   size between two steps goes to the nearer one in that direction. */
function scaleStep(scale: number, direction: number): number | null {
  const next = direction < 0
    ? SCALE_STEPS.findLast((s) => s < scale - 0.001)
    : SCALE_STEPS.find((s) => s > scale + 0.001);
  return next ?? null;
}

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
  try {
    return localStorage.getItem(PAGED_KEYS[kind]) === 'true';
  } catch {
    return false;
  }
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

/* How long a press on the signature tool takes to draw a new one instead. */
const LONG_PRESS_MS = 500;

/* A picture the engine takes: PNG, JPEG or GIF, of at most 10 MiB. Anything
   else the browser can show goes in as a PNG. */
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif'];
const PICTURE_BYTES = 10 * 1024 * 1024;
/** The longest side of a picture drawn anew, in pixels. */
const REDRAWN_SIDE = 4096;
/** The longest side a new picture gets, in centimetres. */
const PICTURE_SIDE = 12;

/*
  The apps' forty colours: eight hues, each from very light to very dark, laid
  out a hue to a column. Named as the apps read them out.
*/
const palette40 = () => {
  const hues: [string, string[]][] = [
    ['gray', ['#ffffff', '#bdbdbd', '#757575', '#424242', '#000000']],
    ['red', ['#ffcdd2', '#ef9a9a', '#e53935', '#c62828', '#7f0000']],
    ['orange', ['#ffe0b2', '#ffb74d', '#fb8c00', '#ef6c00', '#8a3800']],
    ['yellow', ['#fff59d', '#ffee58', '#ffeb3b', '#c0a600', '#756500']],
    ['green', ['#c5e1a5', '#a5d6a7', '#43a047', '#2e7d32', '#145218']],
    ['blue', ['#b3e5fc', '#90caf9', '#1e88e5', '#1565c0', '#0d3773']],
    ['purple', ['#e1bee7', '#ce93d8', '#8e24aa', '#6a1b9a', '#38006b']],
    ['pink', ['#f8bbd0', '#f48fb1', '#d81b60', '#ad1457', '#6a0032']],
  ];
  const shades = ['VeryLight', 'Light', 'Normal', 'Dark', 'VeryDark'];
  const hueKey = (hue: string) => `viewer.hue${hue[0].toUpperCase()}${hue.slice(1)}`;
  const name = (hue: string, shade: number, hex: string) => {
    if (hex === '#ffffff') return t('viewer.white');
    if (hex === '#000000') return t('viewer.black');
    const named = t(`viewer.shade${shades[shade]}`, { hue: t(hueKey(hue)) });
    return named[0].toUpperCase() + named.slice(1);
  };
  return shades.flatMap((_, shade) => hues.map(([hue, hexes]) => ({ hex: hexes[shade], name: name(hue, shade, hexes[shade]) })));
};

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
const INSERTS: Record<string, string> = {
  picture: 'insertImage',
  table: 'insertTable',
  comment: 'insertComment',
};

/* The row and column edits of a sheet, as the table of a text takes them at
   the caret's cell. */
const TABLE_EDITS: Record<string, string> = {
  insertRows: 'insertTableRow',
  deleteRows: 'removeTableRow',
  insertColumns: 'insertTableColumn',
  deleteColumns: 'removeTableColumn',
  removeTable: 'removeTable',
};

/*
  Loaded once per page, whatever mounts. The rejection is not cached, so a
  failed first attempt can be retried by opening something again.
*/
let odrPromise: Promise<any> | null = null;

function loadOdr() {
  if (!odrPromise) {
    odrPromise = import(/* @vite-ignore */ ODR_ENTRY)
      .then((m) => m.Odr.load())
      .catch((e) => {
        odrPromise = null;
        throw e;
      });
  }
  return odrPromise;
}

/* Every type the engine knows, by ordinal: what it can do, and what to call the
   bytes when one is handed back as a download. */
let types: Map<number, any> | null = null;

function typeInfo(odr: any, fileType: number | undefined) {
  if (fileType === undefined) return undefined;
  if (!types) {
    types = new Map();
    for (const t of odr.fileTypes()) types.set(t.fileType, t);
  }
  return types.get(fileType);
}

/* Only to look the type up, never to force it: `open` detects for itself, from
   the same bytes and name. The name is what tells markdown from plain text. A
   file it cannot place at all is not our problem here either - `open` says so
   in a moment, with a better message. */
function detectedType(odr: any, bytes: Uint8Array, name: string): number | undefined {
  try {
    const found = odr.detect(bytes, name).fileTypes;
    return found[found.length - 1];
  } catch {
    return undefined;
  }
}

/* Whether a checkpoint is still of the kind it was made of. A damaged one can
   pass as plain text. Edits can turn a csv into plain text, so any text will
   do for a text. */
function sameKind(odr: any, kind: string | undefined, info: any) {
  if (!kind || info?.mimeTypes?.[0] === kind) return true;
  const text = odr.enums.FileCategory.text;
  return info?.category === text && odr.fileTypes().some((t: any) => t.category === text && t.mimeTypes?.[0] === kind);
}

/* The type a file name states by its ending. */
function typeNamed(odr: any, name: string) {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return odr.fileTypes().find((t: any) => t.extensions?.includes(ext) && t.capabilities?.translateHtml);
}

/* The type a blank document named `Untitled.<ext>` is made as, where the
   engine can make one. */
function blankType(odr: any, name: string): number | undefined {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return odr.fileTypes().find((t: any) => t.capabilities?.create && t.extensions?.includes(ext))?.fileType;
}

/* `#rrggbb` to the 0..1 rgb triple the annotator takes. */
function rgbOf(hex: string): number[] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/* Whether a JPEG lies on its side with an EXIF note to turn it. The browser
   follows the note, but office suites do not. */
async function isTurned(file: File) {
  const view = new DataView(await file.slice(0, 128 * 1024).arrayBuffer());
  try {
    if (view.getUint16(0) !== 0xffd8) return false;
    // the segments ahead of the picture; EXIF is an APP1
    for (let at = 2; view.getUint8(at) === 0xff && view.getUint8(at + 1) !== 0xda; ) {
      if (view.getUint8(at + 1) === 0xe1 && view.getUint32(at + 4) === 0x45786966) {
        const tiff = at + 10;
        const little = view.getUint16(tiff) === 0x4949;
        const tags = tiff + view.getUint32(tiff + 4, little);
        for (let i = 0; i < view.getUint16(tags, little); i++) {
          const tag = tags + 2 + i * 12;
          if (view.getUint16(tag, little) === 0x0112) return view.getUint16(tag + 8, little) > 1;
        }
      }
      at += 2 + view.getUint16(at + 2);
    }
  } catch {
    // cut short or damaged: whether it is a picture is for the browser to say
  }
  return false;
}

/* A picked picture as `odr.editing.insertImage` takes it: base64, and a size
   on the page, its own at 96 dpi unless that is too large. */
async function pictureOf(file: File) {
  const turned = await isTurned(file);
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  let blob: Blob = file;
  // a gif would lose its animation, so a large one is refused
  const large = file.size > PICTURE_BYTES && file.type !== 'image/gif';
  if (turned || large || !PICTURE_TYPES.includes(file.type)) {
    const canvas = document.createElement('canvas');
    // Safari draws nothing on a canvas much larger than this
    const scale = Math.min(1, REDRAWN_SIDE / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const encoded = (type: string) =>
      new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), type, 0.9),
      );
    blob = await encoded(turned || file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png');
    if (blob.size > PICTURE_BYTES && blob.type === 'image/png') {
      // a jpeg has no transparency, so what is clear becomes white
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      blob = await encoded('image/jpeg');
    }
  }
  bitmap.close();
  if (blob.size > PICTURE_BYTES) throw new RangeError('too large');
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const cm = (pixels: number) => (pixels / 96) * 2.54;
  const fit = Math.min(1, PICTURE_SIDE / cm(Math.max(width, height)));
  const length = (pixels: number) => `${Math.max(0.01, cm(pixels) * fit).toFixed(2)}cm`;
  return {
    data: url.slice(url.indexOf(',') + 1),
    type: blob.type,
    width: length(width),
    height: length(height),
  };
}

/*
  The bridge goes in just before `</body>`: after the renderer's own scripts,
  which are written at the end of the body, so everything it wires exists by
  the time it runs. A view without a body - there is none today - gets it at
  the end, where it still runs.
*/
function withBridge(html: string) {
  const script = `<script>${bridgeSource}</script>`;
  const end = html.lastIndexOf('</body>');
  return end < 0 ? html + script : html.slice(0, end) + script + html.slice(end);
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
  const find = <T extends HTMLElement>(name: string) =>
    root.querySelector<T>(`[data-viewer-${name}]`);
  const need = <T extends HTMLElement>(name: string) => {
    const el = find<T>(name);
    if (!el) throw new Error(`viewer: no [data-viewer-${name}] inside the root`);
    return el;
  };
  const all = <T extends HTMLElement>(name: string) =>
    root.querySelectorAll<T>(`[data-viewer-${name}]`);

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
  const zoomBar = need('zoom');
  const zoomOutBtn = need<HTMLButtonElement>('zoom-out');
  const zoomInBtn = need<HTMLButtonElement>('zoom-in');
  const zoomLabel = need<HTMLButtonElement>('zoom-level');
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
  const groupedEls = [...all('in')];
  const wideEls = [...all('wide')];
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
  const palette = need('palette');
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
  const commentForm = need<HTMLFormElement>('comment');
  const commentText = need<HTMLInputElement>('comment-text');
  const commentAuthor = need<HTMLInputElement>('comment-author');
  const commentCloseBtn = need<HTMLButtonElement>('comment-close');
  const overviewOpenBtns = [...all<HTMLButtonElement>('overview-open')];
  const overviewStrip = need('overview-strip');
  const overviewLine = need('overview-line');
  const overviewTitle = need('overview-title');
  const overviewHistory = need('overview-history');
  const partBtns = all<HTMLButtonElement>('part');
  const signOpenBtn = need<HTMLButtonElement>('sign-open');
  const signDialog = need<HTMLDialogElement>('sign');
  const signPad = need<HTMLCanvasElement>('sign-pad');
  const signKeep = need<HTMLInputElement>('sign-keep');
  const signClearBtn = need<HTMLButtonElement>('sign-clear');
  const signCancelBtn = need<HTMLButtonElement>('sign-cancel');
  const signDoneBtn = need<HTMLButtonElement>('sign-done');
  const signToast = need('sign-toast');
  const printBtn = need<HTMLButtonElement>('print');
  const presentBtn = need<HTMLButtonElement>('present');
  const presentStopBtn = need<HTMLButtonElement>('present-stop');
  const scaleOpenBtn = need<HTMLButtonElement>('scale-open');
  const pagedBtn = need<HTMLButtonElement>('paged');
  const pageTurn = need('page-turn');
  const pageStepBtns = all<HTMLButtonElement>('page-step');
  const pageNumber = need('page-number');
  const scalePopup = need('scale');
  const scaleStepBtns = all<HTMLButtonElement>('scale-step');
  const scaleLevel = need<HTMLButtonElement>('scale-level');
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
  const toolColors = [...all<HTMLInputElement>('tool-color')];
  const toolBars = [...all('tool-bar')];
  const history = need('history');
  /* In the bar on a phone, at the end of the strip in a wide window. */
  const undoBtns = all<HTMLButtonElement>('undo');
  const redoBtns = all<HTMLButtonElement>('redo');
  const findOpenBtn = need<HTMLButtonElement>('find-open');
  const findStrip = need('find');
  const findText = need<HTMLInputElement>('find-text');
  const findCount = need('find-count');
  const findPreviousBtn = need<HTMLButtonElement>('find-previous');
  const findNextBtn = need<HTMLButtonElement>('find-next');
  const findCloseBtn = need<HTMLButtonElement>('find-close');
  const readOpenBtn = need<HTMLButtonElement>('read-open');
  const readStrip = need('read');
  const readPreviousBtn = need<HTMLButtonElement>('read-previous');
  const readToggleBtn = need<HTMLButtonElement>('read-toggle');
  const readPauseIcon = need('read-pause');
  const readPlayIcon = need('read-play');
  const readNextBtn = need<HTMLButtonElement>('read-next');
  const readVoice = need<HTMLSelectElement>('read-voice');
  const readCloseBtn = need<HTMLButtonElement>('read-close');
  /* Everything about the open document. Inside the hidden box on the demo, and
     the right-hand half of the page's only bar on `/tryit`, which has to empty
     itself when the document goes. */
  const openOnly = all('open');
  /* Only the demo has these: links out to the full-screen page, which is
     pointless on the full-screen page itself. */
  const expandLinks = all('expand');

  let currentFrame: HTMLIFrameElement | null = null;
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
  /** The zoom the frame reports, 1 being actual size. */
  let currentZoom = 1;
  /** Whether the page has `odr.search`, as the frame reports it. */
  let canFind = false;
  /** Whether the page has `odr.readAloud`, as the frame reports it. */
  let canRead = false;

  /** The keys `odr.editing.format` takes in this document. */
  let formatKeys: string[] = [];
  /** The calls of `odr.editing` this page takes. */
  let gestures: string[] = [];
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
  /** A slide show runs. */
  let presenting = false;
  /** The scale of the text, 1 being the size the document states; null where
      the document has none. */
  let textScale: number | null = null;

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
  let positionOnReady: unknown = null;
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

  /** Answers the frame owes, by the id of the question. */
  const asks = new Map<number, (detail: { value?: any; error?: string }) => void>();
  let nextAsk = 1;

  const reader = createReader({
    progress: (id, begin, end) => call('readAloud.progress', id, begin, end),
    done: (id) => call('readAloud.done', id),
    onVoices: () => {
      paintVoices();
      paintChrome();
    },
    onPause: paintRead,
    onEnd: (failed) => {
      showRead(false);
      if (failed) showAlert(t('viewer.voiceFailed'), 'warn');
    },
  }, signal);

  /** False for a document beside or behind the one in use: it must not take the focus. */
  const inFront = () => pane?.isActive() !== false;
  const dirty = () => editDirty || engineDirty || marksDirty || taken.length > 0 || restored;

  /* `*` because the frame has no origin to name. */
  function post(message: Record<string, unknown>) {
    currentFrame?.contentWindow?.postMessage(message, '*');
  }

  /** Calls `odr.<name>` in the page, without an answer. */
  function call(name: string, ...args: unknown[]) {
    post({ call: name, args });
  }

  /* A call with an answer. A frame that never answers - torn down meanwhile -
     fails the ask rather than hanging the button that waits on it. */
  function ask(name: string, ...args: unknown[]): Promise<any> {
    return question({ call: name, args });
  }

  function question(message: Record<string, unknown>): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = nextAsk++;
      const timer = window.setTimeout(() => {
        asks.delete(id);
        reject(new Error(t('viewer.noAnswer')));
      }, 5000);
      asks.set(id, ({ value, error }) => {
        window.clearTimeout(timer);
        if (error === undefined) resolve(value);
        else reject(new Error(error));
      });
      post({ ...message, id });
    });
  }

  function answered(detail: { id: number; value?: any; error?: string }) {
    const settle = asks.get(detail?.id);
    asks.delete(detail?.id);
    settle?.(detail);
  }

  /* An edit that first asks the page where it is. One at a time, so that a
     second press asks after the first one moved. */
  let turn: Promise<void> = Promise.resolve();
  function inTurn(step: () => Promise<void>) {
    const frame = currentFrame;
    turn = turn
      .then(() => (frame === currentFrame ? step() : undefined))
      .catch((e) => console.warn(e));
  }

  const format = (style: Record<string, unknown>) => call('editing.format', style);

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
    readOpenBtn.hidden = !(canRead && reader.voices().length);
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
    scaleOpenBtn.hidden = textScale === null;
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
    zoomBar.classList.toggle('max-sm:hidden', paged);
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
      closePalette();
      showComment(false);
    }
    formatGroup.hidden = !canFormat;
    for (const el of keyedEls) el.hidden = !(el.dataset.viewerKey ?? '').split(' ').some(takes);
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
  function takes(key: string) {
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
        ? [...groupBtns].find((b) => b.dataset.viewerGroup === from)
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
    if (!changing) showSheetMenu(null);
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
          tab.addEventListener('mousedown', (e) => e.preventDefault());
          tab.addEventListener('click', () => turnToSheet(i));
          // A long press on a touch screen comes as this too.
          tab.addEventListener('contextmenu', (e) => {
            if (sheetMoreBtn.hidden) return;
            e.preventDefault();
            turnToSheet(i);
            if (i !== pageIndex) showRead(false);
            pageIndex = i;
            paintTabs();
            showSheetMenu(tab);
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
    post({ odrViewer: true, type: 'closeCell' });
    call('setPage', index);
  }

  /* Only the row of tabs moves. `scrollIntoView` could move the page around it too. */
  function showTab(tab: Element) {
    const row = sheetList.getBoundingClientRect();
    const at = tab.getBoundingClientRect();
    if (at.left < row.left) sheetList.scrollLeft -= row.left - at.left;
    else if (at.right > row.right) sheetList.scrollLeft += at.right - row.right;
  }

  /* What moves or deletes the sheet shown, above the tab or the arrow. */
  function showSheetMenu(from: HTMLElement | null) {
    sheetMenu.hidden = !from;
    sheetMoreBtn.setAttribute('aria-expanded', String(from !== null));
    if (!from) return;
    for (const b of sheetMoveBtns) {
      const to = pageIndex + Number(b.dataset.viewerSheetMove);
      b.disabled = to < 0 || to >= sheetNames.length;
    }
    sheetDeleteBtn.disabled = sheetNames.length < 2;
    const at = from.getBoundingClientRect();
    sheetMenu.style.bottom = `${window.innerHeight - at.top + 4}px`;
    sheetMenu.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - sheetMenu.offsetWidth - 8))}px`;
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
  function paintSelection(style: Record<string, unknown>) {
    const pressed: Record<string, boolean> = {
      superscript: style.position === 'super',
      subscript: style.position === 'sub',
      orderedList: style.list === 'ordered',
      unorderedList: style.list === 'unordered',
    };
    for (const b of styleBtns) {
      const name = b.dataset.viewerStyle ?? '';
      b.setAttribute('aria-pressed', String(pressed[name] ?? style[name] === true));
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
    sizeSelect.value = [...sizeSelect.options].some((o) => o.value === size) ? size : '';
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
  function paintList(style: Record<string, unknown>) {
    const kind = typeof style.list === 'string' ? style.list : null;
    if (kind !== list || !labelSelect.options.length) {
      labelSelect.replaceChildren(
        new Option('–', ''),
        ...(LABELS[kind ?? ''] ?? []).map(({ label, name }) => new Option(name, JSON.stringify(label))),
      );
    }
    list = kind;
    const label = style.listLabel ? JSON.stringify(style.listLabel) : '';
    labelSelect.value = [...labelSelect.options].some((o) => o.value === label) ? label : '';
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
      call(on ? 'editing.enable' : 'editing.disable');
      // A sheet computes its formula cells in the page. The module loads now,
      // so that the first edit does not wait for it.
      if (on && sheet) call('editing.loadFormulas');
    }
    if (on && keepsChanges) maker.warm();
    if (on && inFront()) currentFrame?.focus();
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
    armed without `press`. A second press disarms it too, but not right after a
    `fresh` one was drawn.
  */
  function sendTool(tool: string | null, recolor = false, fresh = false) {
    if (tool === 'stamp') {
      // another document may have kept one since
      signature ??= keptSignature();
      if (!signature) {
        openSignature();
        return;
      }
      if (armedTool === 'stamp' && !fresh) {
        call('annotation.setTool', null);
        return;
      }
      call('annotation.setStamp', { strokes: signature });
      call('annotation.setColor', rgbOf(SIGNATURE.color));
      call('annotation.setWidth', SIGNATURE.width);
      call('annotation.setTool', 'stamp');
    } else if (tool) {
      const style = { color: rgbOf(colorOf(tool)), width: INK_WIDTH };
      call(recolor ? 'annotation.recolor' : 'annotation.press', tool, style);
    } else {
      call('annotation.setTool', null);
    }
  }

  /*
    The signature: strokes drawn once on the pad, as `odr.annotation.setStamp`
    takes them. It stays in this page, and in this browser's storage only
    where the visitor ticks the box. Without the tick it is used in this
    document only, and a kept one goes. A drawing replaces the one before:
    there is one signature, not a list.
  */
  const SIGNATURE_KEY = 'odr-signature';
  let signature: number[][] | null = keptSignature();
  let drawn: number[][] = [];

  function keptSignature(): number[][] | null {
    try {
      const kept = JSON.parse(localStorage.getItem(SIGNATURE_KEY) ?? 'null');
      const valid =
        Array.isArray(kept) &&
        kept.length > 0 &&
        kept.every((s) => Array.isArray(s) && s.length >= 2 && s.length % 2 === 0 && s.every(Number.isFinite));
      return valid ? kept : null;
    } catch {
      return null;
    }
  }

  function paintPad() {
    const ratio = window.devicePixelRatio || 1;
    signPad.width = signPad.clientWidth * ratio;
    signPad.height = signPad.clientHeight * ratio;
    const pen = signPad.getContext('2d')!;
    pen.scale(ratio, ratio);
    pen.strokeStyle = SIGNATURE.color;
    pen.lineWidth = 2.5;
    pen.lineCap = pen.lineJoin = 'round';
    for (const stroke of drawn) {
      pen.beginPath();
      pen.moveTo(stroke[0], stroke[1]);
      for (let i = 2; i < stroke.length; i += 2) pen.lineTo(stroke[i], stroke[i + 1]);
      // a dot has no line to draw
      if (stroke.length === 2) pen.lineTo(stroke[0], stroke[1] + 0.01);
      pen.stroke();
    }
    signDoneBtn.disabled = drawn.length === 0;
  }

  function openSignature() {
    drawn = signature ? signature.map((s) => [...s]) : [];
    signKeep.checked = keptSignature() !== null;
    signDialog.showModal();
    paintPad();
  }

  function doneSignature() {
    signature = drawn;
    try {
      if (signKeep.checked) localStorage.setItem(SIGNATURE_KEY, JSON.stringify(signature));
      else localStorage.removeItem(SIGNATURE_KEY);
    } catch {
      // a browser that keeps nothing keeps no signature
    }
    signDialog.close();
    sendTool('stamp', false, true);
  }

  /*
    The slide show is the page's: it fits a slide to the frame and steps it.
    Here the frame gets the whole window, and the whole screen where the
    browser gives it. An iPhone does not, so the fixed frame and the button to
    leave it are there without it.
  */
  const PRESENTING = ['!fixed', '!inset-0', '!h-auto', '!w-auto', 'z-50'];

  function present(on: boolean) {
    if (!on) {
      call('presentation.stop');
      return;
    }
    // From the slide the edits act on, which need not be the top one in view.
    const frame = currentFrame;
    const from = modeOn ? ask('editing.currentSlide').catch(() => null) : Promise.resolve(null);
    void from.then((slide) => {
      if (currentFrame !== frame) return;
      if (typeof slide === 'number') call('presentation.start', slide);
      else call('presentation.start');
    });
    showRead(false);
    void frameHost.requestFullscreen?.().catch(() => {});
    currentFrame?.focus();
  }

  function paintPresenting(on: boolean) {
    presenting = on;
    for (const c of PRESENTING) frameHost.classList.toggle(c, on);
    presentStopBtn.hidden = !on;
    if (!on && document.fullscreenElement === frameHost) void document.exitFullscreen().catch(() => {});
  }

  /* The text size is a popup under its button, at the button's right edge
     and inside the window, as the palette is under its arrow. */
  function showScale(on: boolean) {
    scalePopup.hidden = !on;
    scaleOpenBtn.setAttribute('aria-expanded', String(on));
    if (!on) return;
    const at = scaleOpenBtn.getBoundingClientRect();
    scalePopup.style.top = `${at.bottom + 4}px`;
    scalePopup.style.left = `${Math.max(8, Math.min(at.right - scalePopup.offsetWidth, window.innerWidth - scalePopup.offsetWidth - 8))}px`;
  }

  function paintScale() {
    const scale = textScale ?? 1;
    scaleLevel.textContent = `${Math.round(scale * 100)}%`;
    for (const b of scaleStepBtns) {
      b.disabled = scaleStep(scale, Number(b.dataset.viewerScaleStep)) === null;
    }
  }

  /* The reader picked a size: the page takes it, and the next text document
     opens at it. The strip shows it at once, so quick presses each take a
     step; `textScaleChange` confirms it. */
  function setScale(scale: number) {
    textScale = scale;
    paintScale();
    call('setTextScale', scale);
    try {
      if (scale === 1) localStorage.removeItem(SCALE_KEY);
      else localStorage.setItem(SCALE_KEY, String(scale));
    } catch {
      // a browser that keeps nothing starts each document at 100%
    }
  }

  /* Opens the strip a comment is typed into. The name is asked here and kept
     in this browser, because a comment carries one. */
  const AUTHOR_KEY = 'odr-comment-author';

  function showComment(on: boolean) {
    commentForm.hidden = !on;
    if (!on) return;
    try {
      commentAuthor.value ||= localStorage.getItem(AUTHOR_KEY) ?? '';
    } catch {
      // no name kept
    }
    commentText.value = '';
    commentText.focus();
  }

  async function insertPicture(file: File) {
    const frame = currentFrame;
    try {
      const image = await pictureOf(file);
      if (currentFrame !== frame) return;
      call('editing.insertImage', image);
      if (inFront()) currentFrame?.focus();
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
        await question({ odrViewer: true, type: 'take' });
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
      const log: string | null = modeOn || editDirty ? await ask('editing.getOperations') : null;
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
        const payload = await ask('annotation.getAnnotations');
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
    busy: () => question({ odrViewer: true, type: 'busy' }).catch(() => true),
    async read() {
      const from = reopen;
      const edits = canMark ? [] : await changes();
      const done = applied.length;
      const marks: string | null = canMark ? await ask('annotation.getAnnotations') : null;
      const position = await ask('getPosition').catch(() => null);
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
    const position = await ask('getPosition').catch(() => null);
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
    for (const [, settle] of asks) settle({ error: t('viewer.documentClosed') });
    asks.clear();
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
    showRead(false);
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
    paintPresenting(false);
    textScale = null;
    showScale(false);
    showComment(false);
    if (signDialog.open) signDialog.close();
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
    showFind(false);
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
    frameHost.replaceChildren();
    currentFrame = null;
    zoomBar.hidden = true;
    cutNote.hidden = true;
  }

  /*
    A fresh iframe per document, appended to a container that is already
    visible. Reusing one long-lived frame looks tidier but races the layout:
    assigning content to a frame the browser has not laid out yet - because it
    was `display:none` a moment ago, or because wasm instantiation hogged the
    main thread through the intervening frames - loads the document and never
    paints it.

    The markup goes in through `srcdoc` rather than a `blob:` URL. Both are
    equivalent on Chrome and Firefox, but iOS Safari does not reliably render a
    `blob:` document inside an iframe - it shows an empty frame - and that is
    what a phone saw here. `srcdoc` also removes the object-URL lifecycle, so
    there is no revoke to get wrong.

    With `embedImages` on and the fonts inlined, the markup is self-contained and needs nothing
    fetched, so the frame reaches no origin at all. What `sandbox` grants it is
    the comment on the attribute below.
  */
  function mountFrame(html: string) {
    const frame = document.createElement('iframe');
    frame.title = t('viewer.renderedDocument');
    // `allow-scripts` without `allow-same-origin`: the renderer's own scripts
    // run - they are the editor, the cell overlay, the annotator and the zoom
    // - and the document gets an opaque origin, so a `javascript:` link in it
    // runs there and nowhere else. This side cannot reach in either, which is
    // what the bridge is for. Granting both would be no sandbox at all.
    // `allow-modals`: without it the browser ignores the frame's `print`.
    frame.setAttribute('sandbox', 'allow-scripts allow-modals');
    // No background of our own: a rendered document paints its own canvas
    // (white for text flow, #525659 behind paginated pages), and forcing white
    // here is what shows through when a phone rubber-bands past the content.
    frame.className = 'h-full w-full border-0';
    frameHost.replaceChildren(frame);
    currentFrame = frame;
    // The old frame's print went with it.
    donePrinting();
    frame.srcdoc = withBridge(html);
  }

  /*
    A new frame for the open document, after a save changed what the file
    holds. The page's state goes with the old frame, so the new one goes to
    where the reader was, and the edit mode is turned on again, when it
    reports in. The zoom fits again.
  */
  async function renderAgain() {
    const doc = currentDoc;
    const position = await ask('getPosition').catch(() => null);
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
    showRead(false);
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
    const frame = currentFrame;
    if (!frame) return false;
    const focused = document.activeElement === frame;
    frame.inert = true;
    const log = await ask('editing.getOperations').catch(() => null);
    if (log && !JSON.parse(log).ops.length) return true;
    frame.inert = false;
    if (focused) frame.focus();
    return false;
  }

  /* The pages of a text document laid out so far, a moment after a turn. */
  let recountTimer: number | undefined;
  function recount() {
    window.clearTimeout(recountTimer);
    const frame = currentFrame;
    recountTimer = window.setTimeout(async () => {
      const count = Number(await ask('getPageCount').catch(() => 0));
      if (frame !== currentFrame || !count || count === pageCount) return;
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
    const position = await ask('getPosition').catch(() => null);
    if (currentDoc !== doc || modeOn || dirty()) return;
    const odr = await loadOdr();
    // The engine works synchronously, so the disabled button paints first.
    await nextFrame();
    if (currentDoc !== doc || modeOn || dirty()) return;
    const options = { ...from.options };
    if (on) layOutPages(odr, options);
    if (textScale !== null) options.textScale = textScale;
    let next: any = null;
    let html: string;
    try {
      next = from.bytes ? odr.open(from.bytes, options) : odr.create(from.blank, options);
      if (next.isPasswordEncrypted()) next.decrypt(savePassword ?? '');
      html = next.render(0).html;
    } catch (e: any) {
      next?.close();
      showAlert(t('viewer.couldNotOpen', { name: currentName }));
      return;
    }
    try {
      if (on) localStorage.setItem(PAGED_KEYS[kind], 'true');
      else localStorage.removeItem(PAGED_KEYS[kind]);
    } catch {
      // a browser that keeps nothing asks again for each document
    }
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
    showRead(false);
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
    post({ odrViewer: true, type: 'print' });
  }

  const printTitle = () => currentName.replace(/\.[^.]+$/, '') || currentName;

  function donePrinting() {
    printing = false;
    // Another document that came to the front meanwhile has its own.
    if (pageTitle !== null && document.title === printTitle()) document.title = pageTitle;
    pageTitle = null;
  }

  /*
    The frame's side of the conversation. Only the current frame is listened
    to: a message from a frame that was torn down, or from anything else on
    the page, is not ours.
  */
  window.addEventListener('message', (event) => {
    if (!currentFrame || event.source !== currentFrame.contentWindow) return;
    const m = event.data;
    // The renderer posts strings, the bridge objects.
    if (typeof m === 'string') {
      onPage(m);
      return;
    }
    if (!m || m.odrViewer !== true) return;
    switch (m.type) {
      case 'background':
        /*
          The renderer paints its canvas on the document's `body` - white
          behind reflowing text, #525659 behind paginated pages - and that is
          what a rubber-band scroll past either end should paint, not the
          host's own colour behind a transparent root. The frame is given the
          colour its document chose. On the element rather than in the
          document, so what is shown stays exactly as the renderer wrote it.
        */
        if (m.color && !/^rgba\(0, 0, 0, 0\)$|^transparent$/.test(m.color)) {
          currentFrame.style.background = m.color;
        }
        break;
      case 'answer':
        answered(m);
        break;
      case 'taken':
        // Kept here and not by who asked: the page does not have them any more.
        if (JSON.parse(m.value).ops.length) taken.push(m.value);
        answered(m);
        paintChrome();
        break;
      case 'focus':
        pane?.onTouch();
        break;
      case 'press':
        pane?.onTouch();
        closePalette();
        showSheetMenu(null);
        overview.hideMenu();
        if (!scalePopup.hidden) showScale(false);
        break;
      case 'table':
        inTable = m.inside === true;
        paintChrome();
        break;
      case 'escape':
        if (!sheetMenu.hidden) showSheetMenu(null);
        else if (!palette.hidden) closePalette();
        else if (!commentForm.hidden) showComment(false);
        else if (!findStrip.hidden) showFind(false);
        else if (!scalePopup.hidden) showScale(false);
        else if (!readStrip.hidden) showRead(false);
        else if (modeOn) setMode(false);
        break;
      case 'find':
        if (canFind) showFind(true);
        break;
      case 'print':
        print();
        break;
      case 'printed':
        donePrinting();
        paintChrome();
        break;
      case 'zoomKey':
        // With Alt, the text size, where the document has one; the page
        // zoom otherwise, as the browser's own keys would.
        if (m.text === true && textScale !== null) {
          const next = m.what === 'fit' ? 1 : scaleStep(textScale, m.what === 'in' ? 1 : -1);
          if (next !== null) setScale(next);
        } else if (m.what === 'fit') {
          call('resetZoom');
        } else {
          nudgeZoom(m.what === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP);
        }
        break;
      case 'entry':
        if (archive && typeof m.path === 'string' && m.path) {
          void openEntry(m.path, m.save === true, typeof m.name === 'string' ? m.name : '');
        }
        break;
    }
  }, { signal });

  /*
    The document is there and says what it offers. The engine answered for the
    format and the document; the page answers for the markup it was given.
  */
  async function onReady(page: any) {
    const frame = currentFrame;
    const taken: string[] = page?.editing?.editable === true ? page.editing.gestures : [];
    const [zoom, shown, scale, layouts, count] = await Promise.all([
      ask('getZoom').catch(() => 1),
      page?.pages ? ask('getPage').catch(() => 0) : 0,
      page?.textScale ? ask('getTextScale').catch(() => null) : null,
      taken.includes('insertSlide') ? ask('editing.slideLayouts').catch(() => []) : [],
      paged ? ask('getPageCount').catch(() => 0) : 0,
    ]);
    if (!frame || currentFrame !== frame) return;

    canEdit = canEdit && page?.editing?.editable === true;
    gestures = taken;
    sheet = page?.sheets === true;
    canFormat = canEdit && gestures.includes('format');
    formatKeys = canFormat ? page.editing.formats : [];
    inserts = Object.keys(INSERTS).filter((what) => gestures.includes(INSERTS[what]));
    // A csv is one sheet and stays one.
    sheetEdits = gestures.includes('insertSheet');
    textBoxes = gestures.includes('insertTextBox');
    slideLayouts = layouts;
    paintLayouts();
    canMark = canMark && page?.annotation === true;
    canArrange = canArrange && canMark;
    canPresent = canPresent && page?.presentation === true;
    canPrint = true;
    canFind = page?.search === true;
    canRead = page?.readAloud === true;
    textScale = scale;
    paintScale();
    pageIndex = Number(shown) || 0;
    pageCount = Number(count) || 0;
    // A frame rendered again after a save has lost the hits, so the search
    // runs again.
    if (canFind && !findStrip.hidden && findText.value) search(0);
    else if (!canFind) showFind(false);
    paintZoom(Number(zoom) || 1);
    zoomBar.hidden = false;
    paintChrome();
    void paintOverview();
    if (editOnReady && canEdit) setMode(true);
    // after the mode, which takes the last message away
    showDropped();
    editOnReady = false;
    if (positionOnReady) call('setPosition', positionOnReady);
    positionOnReady = null;
    if (entryOnReady !== null) {
      frame.focus();
      post({ odrViewer: true, type: 'focusEntry', path: entryOnReady });
      entryOnReady = null;
    }
  }

  function takeSheetNames(names: unknown) {
    if (!Array.isArray(names) || !names.length) return;
    // The sheet that is read can be the one that went.
    if (names.length !== sheetNames.length) showRead(false);
    sheetNames = names.map(String);
    paintChrome();
    if (overviewKind === 'sheet') void paintOverview();
  }

  /*
    What the page posts, rendered with `hostOrigin`: one JSON string of
    `{type, detail}`, the answer to an `ask` or a callback. The page owns the
    wording; the viewer decides what a visitor sees.
  */
  function onPage(message: string) {
    let type: unknown;
    let detail: any;
    try {
      ({ type, detail } = JSON.parse(message));
    } catch {
      return;
    }
    switch (type) {
      case 'answer':
        answered(detail);
        break;
      case 'ready':
        void onReady(detail);
        break;
      case 'zoomChange':
        paintZoom(Number(detail?.zoom) || 1);
        break;
      case 'editModeChange':
        modeOn = detail?.editing === true;
        // The page puts the pen away with the mode.
        if (!modeOn) drawing = null;
        if (detail?.reason) showAlert(refusals()[detail.reason] ?? detail.message, 'warn');
        paintChrome();
        break;
      case 'editChange':
        editDirty = detail?.dirty === true;
        canUndo = detail?.canUndo === true;
        canRedo = detail?.canRedo === true;
        // An undo can bring back a sheet, or take one.
        if (sheetEdits) ask('editing.sheetNames').then(takeSheetNames, () => {});
        if (overviewKind === 'slide') overviewSoon();
        keepSoon();
        paintChrome();
        break;
      case 'pageChange':
        // Only the sheet shown is read, so another tab ends the reading.
        if (sheet && pageIndex !== (Number(detail?.page) || 0)) showRead(false);
        pageIndex = Number(detail?.page) || 0;
        // A text document has more pages as the pagination lays them out,
        // a while after the turn.
        pageCount = Number(detail?.count) || pageCount;
        if (paged && pagedKind === 'text') recount();
        overview.setCurrent(picked ?? pageIndex);
        paintChrome();
        break;
      case 'editRefused':
        showAlert(refusals()[detail?.reason] ?? detail?.message ?? t('viewer.refused'), 'warn');
        break;
      case 'annotationRefused':
        showAlert(t('viewer.refusedLastPage'), 'warn');
        break;
      case 'cellsStale':
        showStale(Array.isArray(detail?.cells) ? detail.cells.length : 0);
        break;
      case 'selectionChange':
        paintSelection(detail ?? {});
        break;
      case 'searchChange':
        paintFind(detail ?? {});
        break;
      case 'readAloud':
        // A message can still come after the strip was closed.
        if (!readStrip.hidden) reader.take(detail ?? null);
        break;
      case 'presentationChange':
        paintPresenting(detail?.running === true);
        break;
      case 'textScaleChange':
        textScale = Number(detail) || 1;
        paintScale();
        break;
      case 'annotationChange':
        // `count` only says whether something is pending. After an erase it
        // can be 0 with an undo left.
        marksVersion++;
        marksDirty = marksSaved || Number(detail?.count) > 0;
        canUndo = detail?.canUndo === true;
        canRedo = detail?.canRedo === true;
        void paintOverview();
        keepSoon();
        paintChrome();
        break;
      case 'annotationToolChange':
        armedTool = typeof detail?.tool === 'string' ? detail.tool : null;
        paintChrome();
        break;
      case 'error':
        console.warn(`renderer error ${detail?.code}: ${detail?.message}`);
        break;
    }
  }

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

  /* The zoom is the renderer's: it fits the document to the frame, refits on
     a rotation, and reports every change. These only ask, and show. */
  function paintZoom(zoom: number) {
    currentZoom = zoom;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    zoomOutBtn.disabled = zoom <= ZOOM_MIN;
    zoomInBtn.disabled = zoom >= ZOOM_MAX;
  }

  /* The label follows at once, so quick presses each take a step; the
     page's `zoomChange` confirms it. */
  function nudgeZoom(factor: number) {
    const value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, currentZoom * factor));
    paintZoom(value);
    call('setZoom', value);
  }

  /*
    The search is the page's: `odr.search` marks every hit, also in the parts
    that the page has not laid out, and scrolls to the selected one. The
    strip only sends the text and the steps, and shows the count that comes
    back. Closing the strip takes the marks away.
  */
  let findTimer: number | undefined;
  function showFind(on: boolean) {
    window.clearTimeout(findTimer);
    findStrip.hidden = !on;
    findOpenBtn.setAttribute('aria-expanded', String(on));
    if (on) {
      findText.focus();
      findText.select();
      return;
    }
    if (findText.value) call('resetSearch');
    findText.value = '';
    paintFind({});
  }

  /* `current` is the place of the selected hit, from 0. While `complete` is
     false, the parts that have not loaded can still add hits. */
  function paintFind(state: { count?: number; current?: number; complete?: boolean }) {
    const count = Number(state.count) || 0;
    const more = state.complete === false;
    findPreviousBtn.disabled = count === 0;
    findNextBtn.disabled = count === 0;
    if (!findText.value) findCount.textContent = '';
    else if (count === 0) findCount.textContent = more ? t('viewer.searching') : t('viewer.noHits');
    else {
      const at = t('viewer.hitOf', { current: num((state.current ?? 0) + 1), count: num(count) });
      findCount.textContent = more ? `${at}…` : at;
    }
  }

  function search(step: number) {
    window.clearTimeout(findTimer);
    const text = findText.value;
    if (!text) call('resetSearch');
    else call(step > 0 ? 'searchNext' : step < 0 ? 'searchPrevious' : 'search', text);
  }

  /*
    Reading aloud. The page walks its text and highlights the word, and
    `read-aloud.ts` speaks it. The strip is open exactly while there is a
    reading, so closing it is the stop.
  */
  function showRead(on: boolean) {
    if (on === !readStrip.hidden) return;
    readStrip.hidden = !on;
    readOpenBtn.setAttribute('aria-expanded', String(on));
    if (on) {
      reader.unlock();
      // From the selection, or else the top of the view, and a presentation
      // to its end rather than a slide at a time.
      call('readAloud.start', 'selection', { continuous: true });
    } else {
      reader.stop();
      call('readAloud.stop');
    }
    paintRead();
  }

  function paintRead() {
    const paused = reader.isPaused();
    readPauseIcon.hidden = paused;
    readPlayIcon.hidden = !paused;
    const label = paused ? t('viewer.goOnReading') : t('viewer.pause');
    readToggleBtn.title = label;
    readToggleBtn.setAttribute('aria-label', label);
  }

  /* The document seldom states its language, so the voice is a choice. The
     first option leaves it to the language of the document or the browser. */
  function paintVoices() {
    const picked = readVoice.value;
    readVoice.replaceChildren(
      new Option(t('viewer.defaultVoice'), ''),
      ...reader.voices().map((v) => new Option(`${v.lang} – ${v.name}`, v.voiceURI)),
    );
    readVoice.value = picked;
    if (readVoice.selectedIndex < 0) readVoice.value = '';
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
      odr = await loadOdr();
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

    const blank = bytes ? undefined : blankType(odr, name);
    /*
      Editable output carries an address on every run and the editor's script,
      which is markup nobody can use where the format cannot be written back
      out. So the type is looked up first, and only a format that can both
      edit and save is rendered for it. The mode still starts off: the pen is
      what turns it on, and only in the frame, so a phone does not raise its
      keyboard over a document being read.
    */
    let info = typeInfo(odr, bytes ? detectedType(odr, bytes, name) : blank);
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
      currentDoc = odr.open(bytes, optionsFor());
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
    const odr = await loadOdr();
    const info = typeInfo(odr, detectedType(odr, entry.bytes, name));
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
  const keepFocus = (e: Event) => e.preventDefault();
  for (const b of [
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
  ]) {
    b.addEventListener('mousedown', keepFocus);
  }
  for (const b of styleBtns) {
    b.addEventListener('click', () => call('editing.toggle', b.dataset.viewerStyle));
  }
  fontSelect.addEventListener('change', () => {
    if (fontSelect.value) format({ font: fontSelect.value });
  });
  // An item of a list moves by a level, any other paragraph by half an inch.
  for (const b of indentBtns) {
    b.addEventListener('click', () => call('editing.shiftIndent', Number(b.dataset.viewerIndent) < 0));
  }

  /* The pen stays on until it is pressed again. The page does not say which
     tool is armed, so it is asked after each press. */
  async function arm(tool: 'pen' | 'eraser' | null) {
    if (tool === 'pen') call('editing.setPen', { color: penColorInput.value, width: `${INK_WIDTH}pt` });
    call('editing.setTool', tool);
    drawing = await ask('editing.getTool').catch(() => null);
    paintChrome();
  }
  for (const b of drawBtns) {
    const tool = b.dataset.viewerDraw as 'pen' | 'eraser';
    b.addEventListener('click', () => inTurn(() => arm(drawing === tool ? null : tool)));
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
    if (!free && !(await question({ odrViewer: true, type: 'hasCaret' }))) {
      if (drawing) await arm(null);
      showAlert(t('viewer.insertNeedsCursor'), 'warn');
      return;
    }
    insert();
  }

  for (const b of insertBtns) {
    b.addEventListener('click', () => {
      const what = b.dataset.viewerInsert;
      if (what === 'comment' && !commentForm.hidden) {
        showComment(false);
        return;
      }
      inTurn(() =>
        atTheCaret(() => {
          if (what === 'picture') imageInput.click();
          else if (what === 'comment') showComment(true);
          else call('editing.insertTable', { rows: 3, columns: 3 });
        }, what),
      );
    });
  }
  imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    imageInput.value = '';
    if (file) void insertPicture(file);
  });
  commentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    // a comment holds no tab
    const text = commentText.value.trim().replace(/\t/g, ' ');
    if (!text) return;
    const author = commentAuthor.value.trim();
    try {
      localStorage.setItem(AUTHOR_KEY, author);
    } catch {
      // the name is asked again
    }
    const frame = currentFrame;
    const taken = await ask('editing.insertComment', { text, author }).catch(() => false);
    // Where the page refused, the alert says why and the text stays.
    if (taken !== true || currentFrame !== frame) return;
    showComment(false);
    currentFrame?.focus();
  });
  commentForm.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    showComment(false);
    currentFrame?.focus();
  });
  commentCloseBtn.addEventListener('click', () => showComment(false));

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
      call('setPage', i);
      overview.setCurrent(i, false);
      if (overview.covers() && !picks) {
        overview.close(false);
        currentFrame?.focus();
      }
    },
    change: (what, i) => inTurn(() => changePart(what, i)),
    move: (from, to) => inTurn(() => movePart(from, to)),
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
    const odr = await loadOdr();
    if (reopen !== from || !overview.isOpen()) return;
    const { hostOrigin, pageLayout, textScale, ...options } = from.options;
    Object.assign(options, {
      editable: false,
      lazyLayout: false,
      fragment: true,
      pageBorders: false,
      viewportWidth: PICTURE_WIDTH,
    });
    const doc = logBase ? odr.open(logBase, options) : odr.create(from.blank, options);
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
        const count = views.length || (await ask('getPageCount').catch(() => 0));
        parts = Array.from({ length: count }, (_, i) => ({ key: `${i}`, picture: i, ...size(i), turn: 0, own: true }));
      } else {
        const pages: { page?: number; rotate?: number }[] = canMark
          ? await ask('annotation.getPages').catch(() => [])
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
      if (what === 'turn') call('annotation.rotatePage', at);
      else if (what === 'new') call('annotation.insertPage', (to = at + 1));
      else if (await ask('annotation.removePage', at)) {
        // Which one went is not always plain to see.
        showAlert(t('viewer.pageDeleted', { page: num(at + 1) }), 'warn');
      }
    } else if (overviewKind === 'slide') {
      if (what === 'new') call('editing.insertSlide', { layout: Number(layoutSelect.value) || 0, index: (to = at + 1) });
      else call('editing.removeSlide', { page: at });
    } else if (what === 'new') call('editing.insertSheet', { index: (to = at + 1) });
    else call('editing.removeSheet', { sheet: at });
    if (what === 'delete') {
      if (picked !== null) picked = at;
      void paintOverview();
    } else follow(to);
  }

  async function movePart(from: number, to: number) {
    if (overviewKind === 'page') call('annotation.movePage', from, to);
    else if (overviewKind === 'slide') call('editing.moveSlide', { page: from, index: to });
    else call('editing.moveSheet', { sheet: from, index: to });
    follow(to);
  }

  function follow(to: number) {
    call('setPage', to);
    pageIndex = to;
    if (picked !== null) picked = to;
    void paintOverview();
  }

  signOpenBtn.addEventListener('click', openSignature);
  /*
    A long press on the tool draws a new signature, for a touch screen, where
    the arrow is small. The click that ends the press is then not a tap on the
    tool. A long touch may also bring the context menu, which goes the same way,
    as does a right click.
  */
  const stampBtn = [...toolBtns].find((b) => b.dataset.viewerTool === 'stamp');
  if (stampBtn) {
    let pressTimer = 0;
    // a pointer is down on the tool, and the click it ends with is its own
    let down = false;
    // that click comes after the pad opened, and is not a tap on the tool
    let pressed = false;
    const drawNew = () => {
      window.clearTimeout(pressTimer);
      pressed = down;
      openSignature();
    };
    stampBtn.addEventListener('pointerdown', (e) => {
      pressed = false;
      if (e.button !== 0) return;
      down = true;
      pressTimer = window.setTimeout(drawNew, LONG_PRESS_MS);
    });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel'] as const) {
      stampBtn.addEventListener(type, () => {
        window.clearTimeout(pressTimer);
        // the click comes after pointerup, and still belongs to the press
        if (type !== 'pointerup') down = false;
      });
    }
    // by then the press is over, whether a click ended it or not
    signDialog.addEventListener('close', () => {
      pressed = false;
      down = false;
    });
    stampBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!signDialog.open) drawNew();
    });
    stampBtn.addEventListener(
      'click',
      (e) => {
        down = false;
        if (!pressed) return;
        pressed = false;
        e.stopImmediatePropagation();
      },
      { capture: true },
    );
  }
  signClearBtn.addEventListener('click', () => {
    drawn = [];
    paintPad();
  });
  signCancelBtn.addEventListener('click', () => signDialog.close());
  signDoneBtn.addEventListener('click', doneSignature);
  let signing = false;
  signPad.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    signing = true;
    signPad.setPointerCapture(e.pointerId);
    drawn.push([e.offsetX, e.offsetY]);
    paintPad();
  });
  signPad.addEventListener('pointermove', (e) => {
    if (!signing || !e.isPrimary) return;
    drawn.at(-1)?.push(e.offsetX, e.offsetY);
    paintPad();
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    signPad.addEventListener(type, () => {
      signing = false;
    });
  }

  presentBtn.addEventListener('click', () => present(true));
  presentStopBtn.addEventListener('click', () => present(false));
  // Escape leaves the full screen of the browser, and the page does not see
  // the key.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && presenting) present(false);
  }, { signal });

  scaleOpenBtn.addEventListener('click', () => showScale(scalePopup.hidden === true));
  pagedBtn.addEventListener('click', () => void setPaged(!paged));
  for (const b of pageStepBtns) {
    // The focus stays in the document, for its keys to turn on.
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => call('setPage', pageIndex + Number(b.dataset.viewerPageStep)));
  }
  // A press outside closes it, in the page here or in the document, which
  // reports it as `press`; so do Escape and a scroll, as for the palette.
  document.addEventListener('mousedown', (e) => {
    const target = e.target as Node;
    if (!scalePopup.hidden && !scalePopup.contains(target) && !scaleOpenBtn.contains(target)) showScale(false);
  }, { signal });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !scalePopup.hidden) {
      showScale(false);
      scaleOpenBtn.focus();
    }
  }, { signal });
  window.addEventListener('scroll', () => showScale(false), { capture: true, passive: true, signal });
  window.addEventListener('resize', () => {
    showScale(false);
    showSheetMenu(null);
  }, { signal });
  for (const b of scaleStepBtns) {
    b.addEventListener('click', () => {
      const next = scaleStep(textScale ?? 1, Number(b.dataset.viewerScaleStep));
      if (next !== null) setScale(next);
    });
  }
  scaleLevel.addEventListener('click', () => setScale(1));

  // On a sheet, a second press sets the cells back to the alignment of their
  // value: text to the start, a number or a date to the right.
  for (const b of alignBtns) {
    b.addEventListener('click', () => {
      const off = sheet && b.getAttribute('aria-pressed') === 'true';
      format({ align: off ? null : b.dataset.viewerAlign });
    });
  }
  for (const b of structureBtns) {
    b.addEventListener('click', () => {
      const edit = b.dataset.viewerStructureCall ?? '';
      const where = b.dataset.viewerStructureWhere;
      if (!sheet) call(`editing.${TABLE_EDITS[edit]}`, { after: where === 'below' || where === 'right' });
      else if (where) call(`editing.${edit}`, where);
      else call(`editing.${edit}`);
    });
  }

  /* The page takes the slide the caret is in, or else the one shown. */
  async function moveSlide(by: number) {
    const [at, count] = await Promise.all([ask('editing.currentSlide'), ask('getPageCount')]);
    // Past either end is no move, and no refusal either.
    if (at !== null && at + by >= 0 && at + by < count) call('editing.moveSlide', { by });
  }
  for (const b of slideBtns) {
    b.addEventListener('click', () => {
      const edit = b.dataset.viewerSlideCall;
      if (edit === 'moveSlide') inTurn(() => moveSlide(Number(b.dataset.viewerSlideStep) || 0));
      else if (edit === 'insertSlide') call('editing.insertSlide', { layout: Number(layoutSelect.value) || 0 });
      else call(`editing.${edit}`, {});
    });
  }

  async function moveSheet(step: number) {
    const to = (await ask('getPage')) + step;
    if (to >= 0 && to < sheetNames.length) call('editing.moveSheet', { index: to });
  }
  sheetNewBtn.addEventListener('click', () => call('editing.insertSheet', {}));
  sheetMoreBtn.addEventListener('click', (e) => {
    showSheetMenu(sheetMenu.hidden ? sheetMoreBtn : null);
    if (e.detail === 0) sheetMenu.querySelector<HTMLButtonElement>('button:enabled')?.focus();
  });
  for (const b of sheetMoveBtns) {
    b.addEventListener('click', (e) => {
      showSheetMenu(null);
      if (e.detail === 0) sheetMoreBtn.focus();
      inTurn(() => moveSheet(Number(b.dataset.viewerSheetMove)));
    });
  }
  sheetDeleteBtn.addEventListener('click', (e) => {
    showSheetMenu(null);
    if (e.detail === 0) sheetMoreBtn.focus();
    call('editing.removeSheet', {});
  });
  document.addEventListener('mousedown', (e) => {
    const target = e.target as Node;
    if (!sheetMenu.contains(target) && !sheetMoreBtn.contains(target)) showSheetMenu(null);
  }, { signal });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || sheetMenu.hidden) return;
    showSheetMenu(null);
    sheetMoreBtn.focus();
  }, { signal });
  sizeSelect.addEventListener('change', () => {
    if (sizeSelect.value) format({ size: sizeSelect.value });
  });
  for (const b of sizeStepBtns) {
    b.addEventListener('click', () => stepSize(Number(b.dataset.viewerSizeStep)));
  }
  for (const b of groupBtns) {
    b.addEventListener('click', (e) => openStripGroup(b.dataset.viewerGroup ?? null, e.detail === 0));
  }
  backBtn.addEventListener('click', (e) => openStripGroup(null, e.detail === 0));
  new ResizeObserver(() => layoutStrip()).observe(tools);

  /*
    A tool button: with text selected in the frame it marks that selection
    once and leaves no tool armed; pressed while armed it disarms; otherwise it
    arms. The frame decides, because only it can see the selection: the
    annotator's `press` does it, and the page reports what is armed.
  */
  for (const b of toolBtns) {
    b.addEventListener('click', () => sendTool(b.dataset.viewerTool ?? 'highlight'));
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
    if (tool.startsWith('mark:')) sendTool(tool.slice(5), true);
    // The pen takes the colour at once, and a colour picked for it arms it.
    else if (tool === 'pen') inTurn(() => arm('pen'));
    else format({ [tool]: hex });
  }

  /** The text colour of the selection, null where it has several. */
  let selectedColor: string | null = null;
  let textColourPicked = false;

  textColorBtn.addEventListener('click', (e) => {
    const hex = colorInput.value;
    const arrow = [...paletteOpenBtns].find((b) => b.dataset.viewerPaletteOpen === 'color');
    if (arrow && (!textColourPicked || hex === selectedColor)) {
      openPalette('color', arrow, e.detail === 0);
    } else {
      closePalette();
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
    b.addEventListener('click', (e) => openPalette(toolOf(b), b, e.detail === 0));
  }

  const RECENT_KEY = 'odr-recent-colors';

  function recentColours(): string[] {
    try {
      const saved = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
      return Array.isArray(saved) ? saved.filter((c) => /^#[0-9a-f]{6}$/.test(c)) : [];
    } catch {
      return [];
    }
  }

  function rememberColour(hex: string) {
    const colour = hex.toLowerCase();
    const recent = [colour, ...recentColours().filter((c) => c !== colour)].slice(0, 8);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
    } catch {
      // a browser that keeps nothing keeps no recent colours
    }
  }

  /*
    The palette under the arrow of `tool`: the colours picked last, the
    colours the page states once it has listed them, the apps' forty, no
    colour where the tool can take it off, and the browser's picker. A pdf mark's
    colour marks a selection once, or recolours the tool if it is armed.
  */
  let paletteTool: string | null = null;

  /** The arrow that opened the palette, which the keyboard goes back to. */
  let paletteOpener: HTMLElement | null = null;

  function openPalette(tool: string, from: HTMLElement, fromKeyboard: boolean) {
    if (paletteTool === tool && !palette.hidden) {
      closePalette();
      return;
    }
    paletteTool = tool;
    const row = (label: string, pick: () => void) => {
      const b = paletteButton(
        'block w-full rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-surface-container',
        pick,
      );
      b.textContent = label;
      return b;
    };
    const recent = recentColours();
    const { none } = colourTools[tool];
    palette.replaceChildren(
      ...(recent.length
        ? [paletteSection('recent', t('viewer.recentColors'), recent.map((hex) => ({ hex, name: hex })))]
        : []),
      paletteSection('all', t('viewer.colors'), palette40()),
      ...(none ? [row(none, () => pickColour(null))] : []),
      row(t('viewer.otherColor'), () => {
        closePalette();
        const input = colourTools[tool].input;
        if (typeof input.showPicker === 'function') input.showPicker();
        else input.click();
      }),
    );
    const at = from.getBoundingClientRect();
    palette.hidden = false;
    palette.style.top = `${at.bottom + 4}px`;
    palette.style.left = `${Math.max(8, Math.min(at.left - 8, window.innerWidth - palette.offsetWidth - 8))}px`;
    for (const b of paletteOpenBtns) b.setAttribute('aria-expanded', String(b === from));
    paletteOpener = from;
    if (fromKeyboard) palette.querySelector('button')?.focus();
    if (canEdit) ask('editing.documentColors').then(showPageColours, () => {});
  }

  /* The page's own colours, between the recent ones and the forty. */
  function showPageColours(colours: unknown) {
    if (palette.hidden || !Array.isArray(colours)) return;
    const seen = new Set<string>();
    const hexes = colours
      .map((c) => String(c).toLowerCase())
      .filter((c) => /^#[0-9a-f]{6}$/.test(c) && !seen.has(c) && seen.add(c))
      .slice(0, 32);
    if (!hexes.length || palette.querySelector('[data-palette-section="page"]')) return;
    palette
      .querySelector('[data-palette-section="all"]')
      ?.before(paletteSection('page', t('viewer.pageColors'), hexes.map((hex) => ({ hex, name: hex }))));
  }

  function paletteSection(id: string, title: string, colours: { hex: string; name: string }[]) {
    const box = document.createElement('div');
    box.dataset.paletteSection = id;
    const heading = document.createElement('p');
    heading.textContent = title;
    heading.className = 'mb-1.5 text-xs text-on-surface-variant';
    const grid = document.createElement('div');
    grid.className = 'mb-3 grid grid-cols-8 gap-1';
    for (const { hex, name } of colours) {
      const swatch = paletteButton('h-7 w-7 rounded-full border border-outline-variant', () => pickColour(hex));
      swatch.style.background = hex;
      swatch.title = name;
      swatch.setAttribute('aria-label', name);
      grid.append(swatch);
    }
    box.append(heading, grid);
    return box;
  }

  function paletteButton(className: string, pick: () => void) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.addEventListener('mousedown', keepFocus);
    b.addEventListener('click', pick);
    return b;
  }

  function pickColour(hex: string | null) {
    const tool = paletteTool;
    closePalette();
    if (tool) applyColour(tool, hex);
  }

  function closePalette() {
    if (palette.hidden) return;
    const hadFocus = palette.contains(document.activeElement);
    palette.hidden = true;
    paletteTool = null;
    for (const b of paletteOpenBtns) b.setAttribute('aria-expanded', 'false');
    if (hadFocus) paletteOpener?.focus();
  }

  document.addEventListener('mousedown', (e) => {
    const target = e.target as Node;
    if (!palette.hidden && !palette.contains(target) && ![textColorBtn, ...paletteOpenBtns].some((b) => b.contains(target))) {
      closePalette();
    }
  }, { signal });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !palette.hidden) closePalette();
  }, { signal });
  // a click into the document is the frame's, which reports it as `press`; and the palette
  // stays where it opened, so a scroll closes it
  window.addEventListener('scroll', () => closePalette(), { capture: true, passive: true, signal });
  for (const b of undoBtns) b.addEventListener('click', () => call(canMark ? 'annotation.undo' : 'editing.undo'));
  for (const b of redoBtns) b.addEventListener('click', () => call(canMark ? 'annotation.redo' : 'editing.redo'));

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

  findOpenBtn.addEventListener('click', () => showFind(findStrip.hidden === true));
  findCloseBtn.addEventListener('click', () => showFind(false));
  findPreviousBtn.addEventListener('click', () => search(-1));
  findNextBtn.addEventListener('click', () => search(1));
  // A search per pause in the typing, not per key.
  findText.addEventListener('input', () => {
    window.clearTimeout(findTimer);
    findTimer = window.setTimeout(() => search(0), 200);
  });
  findText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      search(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      showFind(false);
      currentFrame?.focus();
    }
  });

  for (const b of [readOpenBtn, readPreviousBtn, readToggleBtn, readNextBtn, readCloseBtn]) {
    b.addEventListener('mousedown', keepFocus);
  }
  readOpenBtn.addEventListener('click', () => showRead(readStrip.hidden === true));
  readCloseBtn.addEventListener('click', () => showRead(false));
  readPreviousBtn.addEventListener('click', () => call('readAloud.previous'));
  readNextBtn.addEventListener('click', () => call('readAloud.next'));
  readToggleBtn.addEventListener('click', () => reader.toggle());
  readVoice.addEventListener('change', () => reader.pick(readVoice.value));

  zoomInBtn.addEventListener('click', () => nudgeZoom(ZOOM_STEP));
  zoomOutBtn.addEventListener('click', () => nudgeZoom(1 / ZOOM_STEP));
  zoomLabel.addEventListener('click', () => call('resetZoom'));

  reader.readVoices();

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
      if (signDialog.open) signDialog.close();
      if (presenting) {
        present(false);
        paintPresenting(false);
      }
      closePalette();
      showScale(false);
      showSheetMenu(null);
      showRead(false);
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
