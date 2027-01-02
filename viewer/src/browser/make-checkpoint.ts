import type { Odr } from '@opendocument/odr-core';
import { applyLog } from '../page/apply-log';
import type { CheckpointJob } from '../document/host';

/** The document of a checkpoint. `base` is the file as it was opened. */
export function makeCheckpoint(engine: Pick<Odr, 'open' | 'create'>, base: Uint8Array | null, job: CheckpointJob) {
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
