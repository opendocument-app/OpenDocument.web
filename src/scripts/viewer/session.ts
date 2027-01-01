/*
  One document, from the moment it is asked for until it goes. The next one
  gets a session of its own, so nothing of a document can be left over in the
  one after it, and a step that waited for something knows whether its document
  is still the open one: it compares the session.
*/
import type { Document, OpenOptions } from '@opendocument/odr-core';
import type {
  AnnotationTool,
  DrawingTool,
  EditGesture,
  FormatKey,
  ReadingPosition,
} from '@opendocument/odr-core/page';
import type { Origin } from '../checkpoints';
import { Changes } from './changes';
import type { PagedKind } from './paged-layout';

/** An archive on the way to the open document, to open again on the way back. */
export interface ArchiveStep {
  bytes: Uint8Array;
  name: string;
  handle: FileSystemFileHandle | null;
  /** The path of the entry that was opened from it. */
  entry: string;
}

/** What the engine opened, and what it takes to open it again. */
export interface OpenedDocument {
  engine: Document;
  /** What the logs of the page apply to: the file as it was opened. */
  base: Uint8Array | null;
  /** The file as it was last saved. */
  latest: Uint8Array | null;
  /** The type of a document that has no file. */
  blank?: number;
  options: OpenOptions;
  mime: string;
  /** What decrypted it, for a save that encrypts; null where it is open to
      everybody. */
  password: string | null;
}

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

export interface Session {
  name: string;
  /** The file on the disk that a save writes back to, where there is one. */
  handle: FileSystemFileHandle | null;
  /** That file as it was opened or last saved. */
  origin: Origin | null;
  /** The archives it was opened from, the innermost last. */
  parents: ArchiveStep[];
  /** The checkpoint that it is. */
  checkpoint: string | null;
  /** That checkpoint is not on the screen yet. */
  restoring: boolean;
  /** Null until the engine has it. */
  opened: OpenedDocument | null;
  kind: Kind;
  can: Abilities;
  page: PageState;
  changes: Changes;
  sheetNames: string[];
  /** It shows one page at a time. */
  paged: boolean;
  /** The page still shows what the engine has computed anew, or refused. */
  behind: boolean;
  /** The page marked cells as stale since it was rendered. */
  wentStale: boolean;
  /** Edits were refused, and the user has not read so yet. */
  dropped: boolean;
  /** The user was told that a close loses the changes, so the next one goes
      through. */
  warned: boolean;
  /** For the next frame, once it reports in. */
  next: { edit: boolean; position: ReadingPosition | null; entry: string | null };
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

/** Without `about`, the session of a viewer that shows nothing. */
export const newSession = (about: Partial<Session> = {}): Session => ({
  name: '',
  handle: null,
  origin: null,
  parents: [],
  checkpoint: null,
  restoring: false,
  opened: null,
  kind: { part: null, paged: null, archive: false, drawing: false },
  can: { edit: false, mark: false, arrange: false, present: false, print: false },
  page: newPage(),
  changes: new Changes(),
  sheetNames: [],
  paged: false,
  behind: false,
  wentStale: false,
  dropped: false,
  warned: false,
  next: { edit: false, position: null, entry: null },
  ...about,
});

/** The tools for the look of a selection act here. */
export const canFormat = ({ can, page }: Session) => can.edit && page.gestures.includes('format');

/** Sheets can be added, moved and removed: a workbook, no csv. */
export const canChangeSheets = ({ can, page }: Session) => can.edit && page.gestures.includes('insertSheet');
