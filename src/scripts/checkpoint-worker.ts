/*
  Makes a checkpoint off the main thread: the file as it was opened, decoded
  again, with the changes in it. The page's own document is not touched.
*/
import { applyLog } from './apply-log';

const ODR_ENTRY = `/odr/${__ODR_VERSION__}/index.js`;

export interface CheckpointJob {
  id: number;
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

let odr: Promise<any> | null = null;
let base: Uint8Array | null = null;

function make(engine: any, job: CheckpointJob) {
  const doc = base ? engine.open(base, { name: job.name }) : engine.create(job.blank, {});
  try {
    const locked = job.password !== null;
    if (locked) doc.decrypt(job.password);
    // What the page's engine refused, the user knows of.
    let whole = true;
    job.edits.forEach((log, i) => {
      const kept = applyLog(doc, log);
      if (i >= job.done && kept.length < JSON.parse(log).ops.length) whole = false;
    });
    const bytes: Uint8Array =
      job.marks !== null ? doc.annotate(job.marks) : locked ? doc.save(job.password) : doc.save();
    // A checkpoint of a document with a password must need it too.
    if (locked) {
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

const load = () => (odr ??= import(/* @vite-ignore */ ODR_ENTRY).then((m) => m.Odr.load()));

self.addEventListener('message', async ({ data }: MessageEvent<CheckpointJob | { warm: true }>) => {
  if ('warm' in data) {
    // A failure shows when a checkpoint is made.
    await load().catch(() => {});
    return;
  }
  try {
    if (data.base !== undefined) base = data.base;
    const made = make(await load(), data);
    const bytes = made.bytes.slice();
    self.postMessage({ id: data.id, bytes, whole: made.whole }, { transfer: [bytes.buffer] });
  } catch (e: any) {
    self.postMessage({ id: data.id, error: [e?.name, e?.message].filter(Boolean).join(': ') });
  }
});
