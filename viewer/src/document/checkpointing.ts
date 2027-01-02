/*
  Keeps the changes of the open document. They go into a second decode of the
  file, in an engine of its own, and the document that makes is kept. The
  user's file is written by a save alone. A document with a password is kept
  only as the engine encrypts it.
*/
import { createAutosave } from './autosave';
import type { Checkpoint, CheckpointJob } from './host';
import { t } from '../common/strings';
import { shortTime } from '../common/files';
import type { Session } from './session';
import type { DocumentContext } from './context';

interface Snapshot {
  job: CheckpointJob;
  about: Omit<Checkpoint, 'id' | 'time'>;
}

/** A checkpoint that this window has, until `free`. */
export interface HeldCheckpoint extends Checkpoint {
  free(): void;
}

export type Checkpointing = ReturnType<typeof createCheckpointing>;

export function createCheckpointing(context: DocumentContext, saveCopy: () => void) {
  const { frame, session, alert, signal, platform: { checkpoints } } = context;
  const isOn = checkpoints !== null;
  const maker = checkpoints?.createMaker();
  const autosave = createAutosave<Snapshot>({
    busy: () => frame.ask('getActivity').then(({ composing, pressed }) => composing || pressed, () => true),
    read,
    async keep(id, { job, about }, time) {
      const made = await maker!.make(job).catch((e) => {
        // The next one gets a new engine: this one may be broken.
        maker!.stop();
        throw e;
      });
      await checkpoints!.store({ ...about, id, time }, made.bytes);
      return made.whole;
    },
    drop: (id) => void checkpoints?.drop(id),
    hold: (id) => checkpoints!.hold(id),
    failed: (since) =>
      alert.show({
        message: t('viewer.changesNotKept', { time: shortTime(since) }),
        topic: 'notKept',
        actions: [[t('viewer.saveCopy'), saveCopy]],
      }),
    works: () => alert.clearTopic('notKept'),
  });

  /** Every change since the document was opened: what the page handed over,
      and what it still has. */
  async function changesOf({ changes, page }: Session): Promise<string[]> {
    for (;;) {
      const { logs } = changes;
      const log = page.modeOn || changes.inPage ? await frame.ask('editing.getOperations') : null;
      // A save can take the log over meanwhile. It would be in here twice.
      if (logs.length === changes.logs.length) return log ? [...logs, log] : logs;
    }
  }

  async function read(): Promise<Snapshot | null> {
    const now = session();
    const { opened, can, changes } = now;
    if (!opened) return null;
    const { base } = opened;
    const edits = can.mark ? [] : await changesOf(now);
    const done = changes.applied;
    const marks = can.mark ? await frame.ask('annotation.getAnnotations') : null;
    const position = await frame.ask('getPosition').catch(() => null);
    // Another document, or opened anew.
    if (session() !== now || opened.base !== base || (can.mark && !marks)) return null;
    const { name, place, origin } = now;
    return {
      job: { base, blank: opened.blank, name, edits, done, marks, password: opened.password },
      about: { name, kind: opened.mime, place, origin, position },
    };
  }

  if (isOn) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) autosave.now();
    }, { signal });
    // A checkpoint takes a moment, so a close right after a change asks.
    window.addEventListener('beforeunload', (event) => {
      if (!autosave.pending()) return;
      autosave.now();
      event.preventDefault();
    }, { signal });
  }

  /* Keeps the changes as `id`, for another window to restore. False where the
     engine refused some, or they did not come to rest. */
  async function keepAs(id: string) {
    const told = ({ job }: Snapshot) => JSON.stringify([job.edits, job.marks]);
    let shot = await read();
    // What was under way as the input stopped can still arrive.
    for (let i = 0; shot && i < 5; i++) {
      const made = await maker!.make(shot.job);
      if (!made.whole) break;
      await checkpoints!.store({ ...shot.about, id, time: Date.now() }, made.bytes);
      const now = await read();
      if (now && told(now) === told(shot)) return true;
      shot = now;
    }
    await checkpoints!.discard(id);
    return false;
  }

  return {
    changesOf,
    keepAs,
    /** The changes are others now, or gone. */
    changed() {
      if (!isOn) return;
      if (session().changes.dirty) autosave.changed();
      else autosave.forget();
    },
    /** Loads the engine of the worker, for changes that are about to come. */
    prepare() {
      maker?.warm();
    },
    now: autosave.now,
    /** The changes are in a file, or are not wanted. */
    forget: autosave.forget,
    /** Another document opens, which can be a checkpoint itself. */
    begin(kept?: HeldCheckpoint) {
      autosave.opened();
      if (kept) autosave.adopt(kept.id, kept.free);
    },
    /** The document goes. `keeps`: its checkpoint stays for the next start. */
    end(keeps: boolean) {
      if (keeps) autosave.leave();
      else autosave.forget();
      maker?.stop();
    },
  };
}
