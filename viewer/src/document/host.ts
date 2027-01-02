/*
  What the document layer asks of the app it runs in: an engine, a place for
  files, and a place for changes nobody saved. `browser/platform.ts` answers for
  a web page.
*/
import type { FileTypeInfo, HtmlConfig } from '@opendocument/odr-core';
import type { ReadingPosition } from '@opendocument/odr-core/page';
import type { Engine, Types } from './engine';
import type { OpenRequest } from './open-request';

export interface Platform {
  /** Loads once, whatever asks. After a failure, asking again tries again. */
  loadEngine(): Promise<Engine>;
  files: Files;
  /** Null keeps no unsaved changes. */
  checkpoints: Checkpoints | null;
  /** What the app shows in another way than the viewer does. Asked as a
      document opens, and again by `reload`. */
  display?(info: FileTypeInfo | undefined, odr: Types): HtmlConfig;
  /** Without it, a link opens in a tab of its own. */
  openLink?(href: string): void;
  /** Without it, the bar over the document asks. */
  askToSave?(name: string): Promise<Answer>;
  /** Prints the markup in a window of the app, and gives what to tell the user
      where that failed. Without it, the frame prints itself. */
  print?(name: string, markup: () => Promise<string>): Promise<string | void>;
}

/** What to do with changes nobody saved. */
export type Answer = 'save' | 'discard' | 'cancel';

/** Where a file is, as the app knows it: a handle of the browser, or a path. */
export type Place = NonNullable<unknown>;

/** A file as it was read or written last, to see whether it changed since. */
export interface Origin {
  size: number;
  modified: number;
}

export const sameOrigin = (a: Origin | null, b: Origin | null) =>
  !a || !b || (a.size === b.size && a.modified === b.modified);

export interface Target {
  name: string;
  /** Null gives the user a copy, as a download does. */
  place: Place | null;
  origin: Origin | null;
}

export interface Files {
  /** Asks for files. Null where the app has no way to ask of its own; the page
      then asks with an `<input>`. Called in a click. */
  choose: ((multiple: boolean) => Promise<OpenRequest[] | null>) | null;
  /** The place of something dropped. Called during the drop. */
  placeOf(item: DataTransferItem): Promise<Place | null>;
  /** Asks where a document goes, which is at `from` now. Null: nowhere but a
      copy. `refused` says why it cannot go there. Called in a click. */
  pick(
    name: string,
    mime: string,
    from: Place | null,
  ): Promise<{ place: Place; name: string } | { refused: string } | null | 'cancelled'>;
  /** Gives the file as it is after that. `changed`: something else changed it
      since `origin`, and nothing was saved. */
  write(bytes: Uint8Array, target: Target, mime: string): Promise<Origin | null | 'changed'>;
  /** Gives the user a copy. */
  download(bytes: Uint8Array, name: string, mime: string): void | Promise<void>;
  /** The file as it is now; null where the user or the disk refuses it. */
  look(place: Place): Promise<Origin | null>;
  isSame(a: Place, b: Place): Promise<boolean>;
}

/** A document with changes nobody saved. */
export interface Checkpoint {
  id: string;
  name: string;
  /** The mime type of the document. Older ones do not say it. */
  kind?: string;
  /** Where the original is, where that is known. */
  place: Place | null;
  /** The original as it was opened; null where there was no file. */
  origin: Origin | null;
  position: ReadingPosition | null;
  time: number;
}

export interface Checkpoints {
  /** Those no window has open, the newest first. */
  list(): Promise<Checkpoint[]>;
  bytes(id: string): Promise<Uint8Array | undefined>;
  store(about: Checkpoint, bytes: Uint8Array): Promise<void>;
  drop(id: string): Promise<void>;
  /** Drops it, unless a window has it open. */
  discard(id: string): Promise<void>;
  /** Says that this window has it open, until the call it gives. */
  hold(id: string): () => void;
  /** As `hold`, but null where a window has it already. */
  take(id: string): Promise<(() => void) | null>;
  createMaker(): Maker;
}

/** What a checkpoint is made of. */
export interface CheckpointJob {
  /** The file the changes apply to; left out where the last job had the same. */
  base?: Uint8Array | null;
  /** The type of a document that had no file. */
  blank?: number;
  name: string;
  /** The logs that no file has yet, in order. */
  edits: string[];
  /** How many of them the page's own engine has. */
  done: number;
  /** The marks and page changes of a pdf, in place of the logs. */
  marks: string | null;
  password: string | null;
}

/** The document of a checkpoint. Not `whole`: the engine refused some changes. */
export interface Made {
  bytes: Uint8Array;
  whole: boolean;
}

/** Makes checkpoints with an engine of its own, one for each open document. */
export interface Maker {
  /** Loads the engine, so that the first checkpoint does not wait for it. */
  warm(): void;
  make(job: CheckpointJob): Promise<Made>;
  stop(): void;
}
