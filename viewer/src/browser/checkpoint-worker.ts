/*
  Makes a checkpoint off the main thread: the file as it was opened, decoded
  again, with the changes in it. The page's own document is not touched.
*/
import type { Odr } from '@opendocument/odr-core';
import { applyLog } from '../page/apply-log';
import type { CheckpointJob } from '../document/host';
import { loadOdr } from './load-odr';

export type CheckpointCall = CheckpointJob & { id: number };

let base: Uint8Array | null = null;

function make(engine: Odr, job: CheckpointJob) {
  const doc = base ? engine.open(base, { name: job.name }) : engine.create(job.blank!, {});
  try {
    const { password } = job;
    if (password !== null) doc.decrypt(password);
    // What the page's engine refused, the user knows of.
    let whole = true;
    job.edits.forEach((log, i) => {
      const kept = applyLog(doc, log);
      if (i >= job.done && kept.length < JSON.parse(log).ops.length) whole = false;
    });
    const bytes: Uint8Array =
      job.marks !== null ? doc.annotate(job.marks) : doc.save(password ?? undefined);
    // A checkpoint of a document with a password must need it too.
    if (password !== null) {
      const again = engine.open(bytes, { name: job.name });
      const kept = again.isPasswordEncrypted();
      again.close();
      if (!kept) throw new Error('not encrypted');
    }
    return { bytes, whole };
  } finally {
    doc.close();
  }
}

self.addEventListener('message', async ({ data }: MessageEvent<CheckpointCall | { warm: true }>) => {
  if ('warm' in data) {
    // A failure shows when a checkpoint is made.
    await loadOdr().catch(() => {});
    return;
  }
  try {
    if (data.base !== undefined) base = data.base;
    const made = make(await loadOdr(), data);
    const bytes = made.bytes.slice();
    self.postMessage({ id: data.id, bytes, whole: made.whole }, { transfer: [bytes.buffer] });
  } catch (e: any) {
    self.postMessage({ id: data.id, error: [e?.name, e?.message].filter(Boolean).join(': ') });
  }
});
