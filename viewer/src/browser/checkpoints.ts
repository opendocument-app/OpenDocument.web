/*
  The checkpoints: documents with changes nobody saved, kept in this browser so
  that a crash does not lose them. Nothing here writes to the user's file.
  A transaction of IndexedDB is written whole or not at all, so the checkpoint
  before stays until the new one is complete.
*/
import type { Checkpoint, Checkpoints, CheckpointJob, Made, Maker } from '../document/host';
import { createWorker } from './workers';

/** What nobody restored in this time is deleted. */
const DAYS = 7;

/* `about` has the record of each, `bytes` its document. */
const STORES = ['about', 'bytes'];

/** The record of one, with the name its place has in the database. */
type Stored = Omit<Checkpoint, 'place'> & { handle: Checkpoint['place'] };

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('odr-checkpoints', 2);
    request.onupgradeneeded = () => {
      const { result: db } = request;
      for (const name of STORES) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      // Raw changes that the first version kept, and nothing could open.
      if (db.objectStoreNames.contains('logs')) db.deleteObjectStore('logs');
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
function holdCheckpoint(id: string): () => void {
  let free = () => {};
  const until = new Promise<void>((resolve) => (free = resolve));
  void navigator.locks?.request(LOCK + id, () => until).catch(() => {});
  return free;
}

/** As `holdCheckpoint`, but null where a window has it already. */
async function takeCheckpoint(id: string): Promise<(() => void) | null> {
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
async function discardCheckpoint(id: string) {
  const free = await takeCheckpoint(id);
  if (!free) return;
  await dropCheckpoint(id);
  free();
}

/** The checkpoints no window has open, the newest first. */
async function listCheckpoints(): Promise<Checkpoint[]> {
  try {
    const oldest = Date.now() - DAYS * 24 * 60 * 60 * 1000;
    const all = await read<Stored[]>('about');
    for (const c of all) if (c.time < oldest) await discardCheckpoint(c.id);
    const held = new Set((await navigator.locks?.query())?.held?.map((l) => l.name));
    return all
      .filter((c) => c.time >= oldest && !held.has(LOCK + c.id))
      .sort((a, b) => b.time - a.time)
      .map(({ handle, ...about }) => ({ ...about, place: handle }));
  } catch {
    return [];
  }
}

const checkpointBytes = (id: string) =>
  read<Uint8Array<ArrayBuffer> | undefined>('bytes', id).catch(() => undefined);

const dropCheckpoint = (id: string) =>
  change((tx) => {
    for (const name of STORES) tx.objectStore(name).delete(id);
  }).catch(() => {});

function storeCheckpoint({ place, ...about }: Checkpoint, bytes: Uint8Array) {
  return change((tx) => {
    tx.objectStore('about').put({ ...about, handle: place } satisfies Stored, about.id);
    tx.objectStore('bytes').put(bytes, about.id);
  });
}

/** The worker that makes the documents, one per open document. */
export function checkpointMaker(engineUrl: string): Maker {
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
    const w = createWorker('checkpoint', engineUrl);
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
    warm() {
      worker ??= start();
      worker.postMessage({ warm: true });
    },
    make(job: CheckpointJob): Promise<Made> {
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

export const browserCheckpoints = (engineUrl: string): Checkpoints => ({
  list: listCheckpoints,
  bytes: checkpointBytes,
  store: storeCheckpoint,
  drop: dropCheckpoint,
  discard: discardCheckpoint,
  hold: holdCheckpoint,
  take: takeCheckpoint,
  createMaker: () => checkpointMaker(engineUrl),
});
