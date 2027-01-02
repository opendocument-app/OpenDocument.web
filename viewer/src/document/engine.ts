/* The engine as the viewer sees it: the calls of the renderer, each with an
   answer that comes later. `browser/engine.ts` has one in a worker. */
import type { Detection, Document, FileTypeInfo, HtmlConfig, Odr, OpenOptions } from '@opendocument/odr-core';

/** What the engine knows of file types, without a wait. */
export type Types = Pick<Odr, 'enums' | 'fileTypes'>;

export type Answered =
  | 'annotate'
  | 'editFitting'
  | 'editableContent'
  | 'isPasswordEncrypted'
  | 'listViews'
  | 'permissions'
  | 'read'
  | 'recalculate'
  | 'render'
  | 'save';

/** A document that the engine has open. */
export type EngineDocument = {
  [K in Answered]: (...args: Parameters<Document[K]>) => Promise<ReturnType<Document[K]>>;
} & {
  readonly fileType: number;
  decrypt(password: string): Promise<void>;
  configure(options: HtmlConfig): Promise<void>;
  close(): void;
};

export interface Engine extends Types {
  detect(bytes: Uint8Array, name: string): Promise<Detection>;
  open(bytes: Uint8Array, options: OpenOptions): Promise<EngineDocument>;
  create(fileType: number, options: HtmlConfig): Promise<EngineDocument>;
  /** Ends it, with every document it has open. */
  stop(): void;
}

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

export const typeInfo = (odr: Types, fileType: number | undefined): FileTypeInfo | undefined =>
  odr.fileTypes().find((t) => t.fileType === fileType);

/* Only to look the type up, never to force it: `open` detects for itself, from
   the same bytes and name. The name is what tells markdown from plain text. A
   file it cannot place at all is not our problem here either - `open` says so
   in a moment, with a better message. */
export async function detectedType(odr: Engine, bytes: Uint8Array, name: string): Promise<FileTypeInfo | undefined> {
  try {
    return typeInfo(odr, (await odr.detect(bytes, name)).fileTypes.at(-1));
  } catch {
    return undefined;
  }
}

/** The type a file name states by its ending, of those that can be shown. */
export const typeNamed = (odr: Types, name: string) =>
  odr.fileTypes().find((t) => t.capabilities.translateHtml && t.extensions.includes(extensionOf(name)));

/** The type a blank document of this name is made as, where the engine can
    make one. */
export const blankType = (odr: Types, name: string) =>
  odr.fileTypes().find((t) => t.capabilities.create && t.extensions.includes(extensionOf(name)));

/* Whether a checkpoint is still of the kind it was made of. A damaged one can
   pass as plain text. Edits can turn a csv into plain text, so any text will
   do for a text. */
export function sameKind(odr: Types, kind: string | undefined, info: FileTypeInfo | undefined) {
  if (!kind || info?.mimeTypes[0] === kind) return true;
  const { text } = odr.enums.FileCategory;
  return info?.category === text && odr.fileTypes().some((t) => t.category === text && t.mimeTypes[0] === kind);
}
