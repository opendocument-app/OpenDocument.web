/* What the tools know of a document: what it is, what it takes, and what its
   page reported. */
import type { AnnotationTool, DrawingTool, EditGesture, FormatKey } from '@opendocument/odr-core/page';

/** What can show one page at a time. */
export type PagedKind = 'pdf' | 'text';

/** What the document takes. The page can take less than the format does. */
export interface Abilities {
  edit: boolean;
  /** The marks of a pdf. */
  mark: boolean;
  /** Pages of a pdf can be moved, turned, added and removed. Its permissions
      can refuse that and still take marks. */
  arrange: boolean;
  present: boolean;
  /** False for a pdf that refuses a print: the renderer prints it blank. */
  print: boolean;
}

export interface Kind {
  /** What the document is made of, for the overview; null where that is one
      piece. */
  part: 'page' | 'slide' | 'sheet' | null;
  /** How it shows one page at a time, where it can. */
  paged: PagedKind | null;
  archive: boolean;
  drawing: boolean;
}

/** What the page in the frame reports. */
export interface PageState {
  ready: boolean;
  /** The pen is pressed: the edit mode, or the marking tools shown. */
  modeOn: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** The calls of `odr.editing` it takes, and the keys of its `format`. */
  gestures: EditGesture[];
  formats: FormatKey[];
  /** Its tools act on the selected cells. */
  sheet: boolean;
  search: boolean;
  readAloud: boolean;
  /** The marking tool that is armed. */
  tool: AnnotationTool | null;
  /** The pen or the eraser of a document. */
  drawing: DrawingTool | null;
  /** The caret is in a table of a text. */
  inTable: boolean;
  /** The layouts a new slide starts from. */
  slideLayouts: string[];
  /** The index of the one that most slides start from. */
  usualLayout: number;
  /** The page, slide or sheet shown, from 0, and the pages laid out so far. */
  index: number;
  count: number;
}

export interface Shown {
  name: string;
  kind: Kind;
  can: Abilities;
  page: PageState;
  sheetNames: string[];
  /** It shows one page at a time. */
  paged: boolean;
}

const newPage = (): PageState => ({
  ready: false,
  modeOn: false,
  canUndo: false,
  canRedo: false,
  gestures: [],
  formats: [],
  sheet: false,
  search: false,
  readAloud: false,
  tool: null,
  drawing: null,
  inTable: false,
  slideLayouts: [],
  usualLayout: 0,
  index: 0,
  count: 0,
});

/** What is known before the page reports. */
export const newShown = (): Shown => ({
  name: '',
  kind: { part: null, paged: null, archive: false, drawing: false },
  can: { edit: false, mark: false, arrange: false, present: false, print: false },
  page: newPage(),
  sheetNames: [],
  paged: false,
});

/** The tools for the look of a selection act here. */
export const canFormat = ({ can, page }: Shown) => can.edit && page.gestures.includes('format');

/** Sheets can be added, moved and removed: a workbook, no csv. */
export const canChangeSheets = ({ can, page }: Shown) => can.edit && page.gestures.includes('insertSheet');
