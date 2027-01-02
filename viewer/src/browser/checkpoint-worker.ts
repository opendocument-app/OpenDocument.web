/*
  Makes a checkpoint off the main thread: the file as it was opened, decoded
  again, with the changes in it. The page's own document is not touched.
*/
import type { CheckpointJob } from '../document/host';
import { loadOdr } from './load-odr';
import { makeCheckpoint } from './make-checkpoint';

export type CheckpointCall = CheckpointJob & { id: number };

let base: Uint8Array | null = null;

self.addEventListener('message', async ({ data }: MessageEvent<CheckpointCall | { warm: true }>) => {
  if ('warm' in data) {
    // A failure shows when a checkpoint is made.
    await loadOdr().catch(() => {});
    return;
  }
  try {
    if (data.base !== undefined) base = data.base;
    const made = makeCheckpoint(await loadOdr(), base, data);
    const bytes = made.bytes.slice();
    self.postMessage({ id: data.id, bytes, whole: made.whole }, { transfer: [bytes.buffer] });
  } catch (e: any) {
    self.postMessage({ id: data.id, error: [e?.name, e?.message].filter(Boolean).join(': ') });
  }
});
