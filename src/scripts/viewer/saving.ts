/*
  The round trip. What the visitor did in the frame comes out of it as the
  engine's own envelope - the operation log for an edit, the marks for a pdf -
  goes into the engine here, and the file the engine writes goes out. The frame
  keeps what it holds either way, so a failure costs the visitor nothing but
  the file.

  Both envelopes are json strings and stay strings: the binding underneath is a
  `std::string`, and an object throws `BindingError` there. A plain text file
  takes the same calls.
*/
import type { Recalculation } from '@opendocument/odr-core';
import type { SheetOp } from '../apply-log';
import { t } from '../strings';
import { afterPaint } from './after-paint';
import { canPickTarget, pickTarget, writeFile } from './save-target';
import type { OpenedDocument, Session } from './session';
import type { ViewContext } from './view-context';

export interface SavingHost {
  /** The document belongs to that file from now on. */
  onPlaced(handle: FileSystemFileHandle): Promise<void>;
  /** A file has the changes. */
  onSaved(): void;
  /** Another program changed the file, so it was not written. */
  onFileChanged(): void;
  /** Something changed, or may be left. */
  onChanged(): void;
  /** Renders the sheet anew, where it shows old results. */
  renderAgain(): Promise<void>;
  showUncomputed(recalculation: Recalculation): void;
  showDropped(): void;
}

export function createSaving({ controls, frame, session, alert, paint }: ViewContext, saveInPlace: boolean, host: SavingHost) {
  const saveBtn = controls.need<HTMLButtonElement>('save');
  /** One save after the other: each starts with what the engine has. */
  let last: Promise<void> = Promise.resolve();

  /*
    A new document in the installed app has no file yet. Its first save asks
    where to put it, and every later save writes there. False where the user
    gave up, or the document went. `elsewhere`: not where the document is now.
  */
  async function choosePlace(now: Session, elsewhere: boolean) {
    if ((now.handle && !elsewhere) || !saveInPlace || !canPickTarget()) return true;
    const picked = await pickTarget(now.name, now.opened!.mime);
    if (picked === 'cancelled' || session() !== now) return false;
    now.handle = picked;
    if (!picked) return true;
    now.name = picked.name;
    now.origin = null;
    paint();
    await host.onPlaced(picked);
    return session() === now;
  }

  /** Whether a file has the changes now. */
  async function save(elsewhere = false) {
    const now = session();
    if (!now.opened || !(await choosePlace(now, elsewhere))) return false;
    let saved = false;
    last = last
      .then(async () => {
        if (session() === now) saved = await write(now, now.opened!);
      })
      .catch((e) => console.warn(e));
    await last;
    return saved;
  }

  async function write(now: Session, opened: OpenedDocument) {
    alert.clear();
    saveBtn.disabled = true;
    // The disabled button has to paint before the engine starts.
    await afterPaint();
    try {
      return await (now.can.mark ? writeMarks(now, opened) : writeEdits(now, opened));
    } catch (e: any) {
      if (session() !== now) return false;
      const detail = e?.message || e?.name || t('viewer.unknownError');
      alert.show({ message: t('viewer.couldNotSave', { name: now.name, detail }) });
      return false;
    } finally {
      paint();
    }
  }

  async function writeMarks(now: Session, opened: OpenedDocument) {
    const marks = await frame.ask('annotation.getAnnotations');
    if (!marks) throw new Error(t('viewer.marksUnreadable'));
    const version = now.changes.marksVersion;
    const bytes = opened.engine.annotate(marks);
    if (!(await toFile(now, bytes))) return false;
    now.changes.marksSaved(version);
    wasSaved(now, bytes);
    return true;
  }

  /*
    A sheet is recalculated before it is saved. `save()` would do that too, but
    only `recalculate()` names the formula cells it touched. The page computes
    its formula cells itself, so it already shows those results. The sheet is
    rendered again only where it does not: see `showsOldResults`. Otherwise the
    frame stays, with its scroll and its selection.
  */
  async function writeEdits(now: Session, opened: OpenedDocument) {
    const ops = await takeEdits(now, opened);
    const recalculation = now.page.sheet ? opened.engine.recalculate() : null;
    if (recalculation) now.behind ||= showsOldResults(now, ops, recalculation);
    const bytes = opened.engine.save(opened.password ?? undefined);
    if (!(await toFile(now, bytes))) return false;
    now.changes.editsSaved();
    wasSaved(now, bytes);
    // Not over something typed while the file was written.
    if (now.behind && !now.changes.inPage) await host.renderAgain();
    if (recalculation) host.showUncomputed(recalculation);
    // else the new page says it, once it is ready
    if (now.behind) host.showDropped();
    return true;
  }

  /*
    Puts the edits of the page into the engine, and gives what they were. The
    page starts a new log: a second save must not apply them again, and what is
    typed from here on is for the next one.
  */
  async function takeEdits(now: Session, opened: OpenedDocument) {
    const { changes, page } = now;
    // A cell that is still open does not count as an edit, but it goes along.
    if (page.modeOn || changes.inPage) {
      const keepsLog = changes.expectLog();
      try {
        await frame.takeLog();
      } catch (e) {
        keepsLog();
        console.warn(e);
        throw new Error(t('viewer.editsUnreadable'));
      }
      // The page counts them no more, and the save can fail.
      if (changes.dirty) host.onChanged();
    }
    const { ops, refused } = changes.applyTo(opened.engine);
    if (refused) now.dropped = now.behind = true;
    return ops;
  }

  /* False where nothing was saved, or the document went. */
  async function toFile(now: Session, bytes: Uint8Array) {
    const { handle } = now;
    const origin = await writeFile(bytes, now, now.opened!.mime);
    if (session() !== now) return false;
    // The user can have picked another place meanwhile.
    if (now.handle === handle) {
      if (origin === 'changed') host.onFileChanged();
      // A download is another file than the one that was opened.
      else now.origin = handle && origin;
    }
    return origin !== 'changed';
  }

  /* The file has the changes, so the checkpoint goes. What was typed while the
     file was written starts the next one. */
  function wasSaved(now: Session, bytes: Uint8Array) {
    now.opened!.latest = bytes;
    host.onSaved();
    if (now.changes.dirty) host.onChanged();
  }

  return { save: () => save(), saveCopy: () => save(true) };
}

/*
  Whether a save changed cells the page does not show anew: ones it could not
  compute, ones on another sheet than the edit, and ones that read a sheet that
  went. The page computes a sheet from that sheet alone.
*/
function showsOldResults(now: Session, ops: SheetOp[], recalculation: Recalculation) {
  const { changed, circular, unevaluated } = recalculation;
  if (!changed.length && !circular.length && !unevaluated.length) return false;
  const sheets = new Set([...ops, ...changed].map(({ sheet }) => sheet).filter((sheet) => sheet !== undefined));
  return now.wentStale || sheets.size > 1 || ops.some(({ op }) => op.endsWith('Sheet'));
}
