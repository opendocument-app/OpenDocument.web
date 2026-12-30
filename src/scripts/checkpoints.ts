/*
  The checkpoints: documents with changes nobody saved, kept in this browser so
  that a crash does not lose them. Nothing here writes to the user's file.
  A transaction of IndexedDB is written whole or not at all, so the checkpoint
  before stays until the new one is complete.
*/
import type { ReadingPosition } from '@opendocument/odr-core/page';
import type { CheckpointJob } from './checkpoint-worker';

/** What nobody restored in this time is deleted. */
const DAYS = 7;

export interface Checkpoint {
  id: string;
  name: string;
  /** The mime type of the document. Older ones do not say it. */
  kind?: string;
  /** Where the original is, in a browser that can say it. */
  handle: FileSystemFileHandle | null;
  /** The original as it was opened; null where there was no file. */
  origin: Origin | null;
  position: ReadingPosition | null;
  time: number;
}

export interface Origin {
  size: number;
  modified: number;
}

export const originOf = (file: File): Origin => ({ size: file.size, modified: file.lastModified });
export const sameOrigin = (a: Origin | null, b: Origin | null) =>
  !a || !b || (a.size === b.size && a.modified === b.modified);

/* `about` has the record of each, `bytes` its document, and `logs` the raw
   changes of one that could not be made. */
const STORES = ['about', 'bytes', 'logs'];

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('odr-checkpoints', 1);
    request.onupgradeneeded = () => {
      for (const name of STORES) request.result.createObjectStore(name);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function change(job: (tx: IDBTransaction) => void) {
  const db = await openStore();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORES, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error);
      job(tx);
    });
  } finally {
    db.close();
  }
}

async function read<T>(store: string, key?: string): Promise<T> {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const from = db.transaction(store).objectStore(store);
      const request = key === undefined ? from.getAll() : from.get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

const LOCK = 'odr-checkpoint-';

/** Says that this window has the checkpoint open. A window that dies lets go. */
export function holdCheckpoint(id: string): () => void {
  let free = () => {};
  const until = new Promise<void>((resolve) => (free = resolve));
  void navigator.locks?.request(LOCK + id, () => until).catch(() => {});
  return free;
}

/** As `holdCheckpoint`, but null where a window has it already. */
export async function takeCheckpoint(id: string): Promise<(() => void) | null> {
  if (!navigator.locks) return () => {};
  return new Promise((resolve) => {
    navigator.locks
      .request(LOCK + id, { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise<void>((free) => resolve(free));
      })
      .catch(() => resolve(null));
  });
}

/** Deletes one, unless a window has it open. */
export async function discardCheckpoint(id: string) {
  const free = await takeCheckpoint(id);
  if (!free) return;
  await dropCheckpoint(id);
  free();
}

/** The checkpoints no window has open, the newest first. */
export async function listCheckpoints(): Promise<Checkpoint[]> {
  try {
    const oldest = Date.now() - DAYS * 24 * 60 * 60 * 1000;
    const logs = await read<{ id: string; time: number }[]>('logs');
    for (const log of logs) if (log.time < oldest) await discardCheckpoint(log.id);
    const all = await read<Checkpoint[]>('about');
    for (const c of all) if (c.time < oldest) await discardCheckpoint(c.id);
    const held = new Set((await navigator.locks?.query())?.held?.map((l) => l.name));
    return all
      .filter((c) => c.time >= oldest && !held.has(LOCK + c.id))
      .sort((a, b) => b.time - a.time);
  } catch {
    return [];
  }
}

export const checkpointBytes = (id: string) =>
  read<Uint8Array<ArrayBuffer> | undefined>('bytes', id).catch(() => undefined);

export const dropCheckpoint = (id: string) =>
  change((tx) => {
    for (const name of STORES) tx.objectStore(name).delete(id);
  }).catch(() => {});

export function storeCheckpoint(about: Checkpoint, bytes: Uint8Array) {
  return change((tx) => {
    tx.objectStore('about').put(about, about.id);
    tx.objectStore('bytes').put(bytes, about.id);
    tx.objectStore('logs').delete(about.id);
  });
}

/** The raw changes, beside the last checkpoint that could be made. */
export const storeLogs = (id: string, name: string, time: number, logs: string[]) =>
  change((tx) => tx.objectStore('logs').put({ id, name, time, logs }, id));

/** The document of a checkpoint. Not `whole`: the engine refused some changes. */
export interface Made {
  bytes: Uint8Array;
  whole: boolean;
}

/** The worker that makes the documents, one per open document. */
export function createMaker() {
  let worker: Worker | null = null;
  let base: Uint8Array | null | undefined;
  let next = 0;
  const jobs = new Map<number, { resolve(made: Made): void; reject(e: Error): void }>();

  function stop(why = 'stopped') {
    worker?.terminate();
    worker = null;
    base = undefined;
    for (const job of jobs.values()) job.reject(new Error(why));
    jobs.clear();
  }

  function start() {
    const w = new Worker(new URL('./checkpoint-worker.ts', import.meta.url), { type: 'module' });
    w.addEventListener('message', ({ data }) => {
      const job = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.bytes) job?.resolve({ bytes: data.bytes, whole: data.whole });
      else job?.reject(new Error(data.error));
    });
    w.addEventListener('error', (e) => stop(e.message || 'the worker failed'));
    return w;
  }

  return {
    /** Loads the engine, so that the first checkpoint does not wait for it. */
    warm() {
      worker ??= start();
      worker.postMessage({ warm: true });
    },
    make(job: Omit<CheckpointJob, 'id'>): Promise<Made> {
      worker ??= start();
      const { base: from, ...rest } = job;
      const id = next++;
      return new Promise((resolve, reject) => {
        jobs.set(id, { resolve, reject });
        worker!.postMessage({ id, ...rest, ...(from === base ? {} : { base: from }) });
        base = from;
      });
    },
    stop: () => stop(),
  };
}
