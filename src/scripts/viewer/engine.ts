/*
  The engine as the page sees it: the calls of the renderer, answered by a
  worker, so the page stays responsive while it works. One worker holds the
  documents of the window.
*/
import type { Detection, Document, FileTypeInfo, HtmlConfig, Odr, OpenOptions } from '@opendocument/odr-core';

export interface EngineCall {
  /** Of the call. One that opens a document gives it this id too. */
  id: number;
  /** Null for a call of the engine itself. */
  document: number | null;
  name: string;
  args: unknown[];
}

/** What the engine knows of file types, without asking the worker. */
export type Types = Pick<Odr, 'enums' | 'fileTypes'>;

type Answered =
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

const ANSWERED: Answered[] = [
  'annotate',
  'editFitting',
  'editableContent',
  'isPasswordEncrypted',
  'listViews',
  'permissions',
  'read',
  'recalculate',
  'render',
  'save',
];

/** A document that the worker has open. */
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
}

interface Waiting {
  resolve(value: any): void;
  reject(e: Error): void;
}

const failure = ({ name, message }: { name: string; message: string }) =>
  Object.assign(new Error(message), { name });

async function start(onGone: () => void): Promise<Engine> {
  const worker = new Worker(new URL('./engine-worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, Waiting>();
  let next = 0;
  let gone: Error | null = null;

  function stop(e: Error) {
    gone = e;
    worker.terminate();
    for (const { reject } of waiting.values()) reject(e);
    waiting.clear();
    onGone();
  }

  worker.addEventListener('message', ({ data: { id, value, error } }) => {
    const call = waiting.get(id);
    waiting.delete(id);
    if (error) call?.reject(failure(error));
    else call?.resolve(value);
  });
  worker.addEventListener('error', (e) => stop(new Error(e.message || 'the worker failed')));

  function call(document: number | null, name: string, args: unknown[], id = next++): Promise<any> {
    if (gone) return Promise.reject(gone);
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, document, name, args } satisfies EngineCall);
    });
  }

  async function opened(name: 'open' | 'create', args: unknown[]): Promise<EngineDocument> {
    const id = next++;
    let fileType: number = await call(null, name, args, id);
    const ask = (method: string, ...given: unknown[]) => call(id, method, given);
    return {
      ...(Object.fromEntries(ANSWERED.map((method) => [method, ask.bind(null, method)])) as any),
      get fileType() {
        return fileType;
      },
      async decrypt(password: string) {
        fileType = await ask('decrypt', password);
      },
      configure: (options: HtmlConfig) => ask('configure', options),
      close: () => void ask('close').catch(() => {}),
    };
  }

  try {
    const { enums, fileTypes } = await call(null, 'about', []);
    return {
      enums,
      fileTypes: () => fileTypes,
      detect: (bytes, name) => call(null, 'detect', [bytes, name]),
      open: (bytes, options) => opened('open', [bytes, options]),
      create: (fileType, options) => opened('create', [fileType, options]),
    };
  } catch (e) {
    if (!gone) stop(e as Error);
    throw e;
  }
}

let loading: Promise<Engine> | null = null;

/** Loads once, whatever asks. One that failed is not kept, so opening
    something again tries again. */
export function loadEngine(): Promise<Engine> {
  loading ??= start(() => (loading = null));
  return loading;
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
