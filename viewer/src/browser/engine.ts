/*
  The engine in a worker, so the page stays responsive while it works. One
  worker holds the documents of the window.
*/
import type { HtmlConfig } from '@opendocument/odr-core';
import type { Answered, Engine, EngineDocument } from '../document/engine';
import { createWorker } from './workers';

export interface EngineCall {
  /** Of the call. One that opens a document gives it this id too. */
  id: number;
  /** Null for a call of the engine itself. */
  document: number | null;
  name: string;
  args: unknown[];
}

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

interface Waiting {
  resolve(value: any): void;
  reject(e: Error): void;
}

const failure = ({ name, message }: { name: string; message: string }) =>
  Object.assign(new Error(message), { name });

async function start(url: string, onGone: () => void): Promise<Engine> {
  const worker = createWorker('engine', url);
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
      stop: () => stop(new Error('the engine was stopped')),
    };
  } catch (e) {
    if (!gone) stop(e as Error);
    throw e;
  }
}

/** One engine for the window, loaded by the first call. One that failed is not
    kept, so opening something again tries again. */
export function browserEngine(url: string) {
  let loading: Promise<Engine> | null = null;
  return () => (loading ??= start(url, () => (loading = null)));
}
