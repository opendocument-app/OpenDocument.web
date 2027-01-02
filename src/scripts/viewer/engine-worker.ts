/* Holds the engine and its documents, and does what `engine.ts` asks for, one
   call after the other. */
import type { Document, Odr } from '@opendocument/odr-core';
import { loadOdr } from '../load-odr';
import type { EngineCall } from './engine';

const documents = new Map<number, Document>();

/* The engine hands out parts of its memory, and a message would copy all of
   it. */
function detach(value: any): [unknown, Transferable[]] {
  if (value instanceof Uint8Array) {
    const own = value.slice();
    return [own, [own.buffer]];
  }
  if (value?.bytes instanceof Uint8Array) {
    const [bytes, buffers] = detach(value.bytes);
    return [{ ...value, bytes }, buffers];
  }
  return [value, []];
}

function callDocument(id: number, name: string, args: unknown[]) {
  const doc = documents.get(id);
  if (!doc) throw new Error('the document is closed');
  if (name === 'close') documents.delete(id);
  const value = (doc as any)[name](...args);
  // `decrypt` can find another type inside than the file had outside.
  return name === 'decrypt' ? doc.fileType : value === doc ? undefined : value;
}

function callEngine(odr: Odr, id: number, name: string, args: any[]) {
  if (name === 'about') return { enums: odr.enums, fileTypes: odr.fileTypes() };
  if (name === 'detect') return odr.detect(args[0], args[1]);
  const doc = name === 'create' ? odr.create(args[0], args[1]) : odr.open(args[0], args[1]);
  documents.set(id, doc);
  return doc.fileType;
}

self.addEventListener('message', async ({ data }: MessageEvent<EngineCall>) => {
  const { id, document, name, args } = data;
  try {
    const odr = await loadOdr();
    const [value, buffers] = detach(
      document === null ? callEngine(odr, id, name, args) : callDocument(document, name, args),
    );
    self.postMessage({ id, value }, { transfer: buffers });
  } catch (e: any) {
    self.postMessage({ id, error: { name: e?.name ?? 'Error', message: String(e?.message ?? e) } });
  }
});
