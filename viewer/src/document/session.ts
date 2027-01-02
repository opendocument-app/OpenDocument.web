/*
  One document, from the moment it is asked for until it goes. The next one
  gets a session of its own, so nothing of a document can be left over in the
  one after it, and a step that waited for something knows whether its document
  is still the open one: it compares the session.
*/
import type { OpenOptions } from '@opendocument/odr-core';
import type { ReadingPosition } from '@opendocument/odr-core/page';
import { Changes } from './changes';
import type { EngineDocument } from './engine';
import type { Origin, Place } from './host';
import { newPage, type Shown } from '../tools/shown';

/** An archive on the way to the open document, to open again on the way back. */
export interface ArchiveStep {
  bytes: Uint8Array;
  name: string;
  place: Place | null;
  /** The path of the entry that was opened from it. */
  entry: string;
}

/** What the engine opened, and what it takes to open it again. */
export interface OpenedDocument {
  engine: EngineDocument;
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

export interface Session extends Shown {
  /** Where the file is that a save writes back to, where there is one. */
  place: Place | null;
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
  changes: Changes;
  /** The page still shows what the engine has computed anew, or refused. */
  behind: boolean;
  /** The page marked cells as stale since it was rendered. */
  wentStale: boolean;
  /** Edits were refused, and the user has not read so yet. */
  dropped: boolean;
  /** For the next frame, once it reports in. */
  next: { edit: boolean; position: ReadingPosition | null; entry: string | null };
}

/** Without `about`, the session of a viewer that shows nothing. */
export const newSession = (about: Partial<Session> = {}): Session => ({
  name: '',
  place: null,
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
  next: { edit: false, position: null, entry: null },
  ...about,
});
