/*
  What was changed in the open document and is in no file yet. It is in three
  places: the log of the page, the logs the page handed over, and the engine.
  The marks of a pdf stay in the page, which gives all of them to each save.
*/
import type { Document } from '@opendocument/odr-core';
import { applyLog, HalfAppliedError, operationsOf, type SheetOp } from '../apply-log';

export class Changes {
  /** The log of the page holds edits. */
  inPage = false;
  /** The document is a checkpoint, which its file does not have. */
  restored = false;

  /** Handed over by the page, and not in the engine yet. */
  #waiting: string[] = [];
  /** In the engine, in order, since the document was opened. */
  #applied: string[] = [];
  /** The engine holds edits that no save carried yet. */
  #inEngine = false;
  /** Set once the engine has only half of a log: no save can go on from there. */
  #broken: HalfAppliedError | null = null;

  #marks = false;
  /** A save carried marks, so taking one back is a change too. */
  #marksSaved = false;
  /** Grows with each change of the marks, to tell one made during a save. */
  #marksVersion = 0;

  get dirty() {
    return this.inPage || this.#inEngine || this.#marks || this.#waiting.length > 0 || this.restored;
  }

  /** Every log the page handed over, in order. They keep the ids the page was
      rendered with, so they fit the file as it was opened, not as saved. */
  get logs(): string[] {
    return [...this.#applied, ...this.#waiting];
  }

  /** How many of `logs` the engine has. */
  get applied() {
    return this.#applied.length;
  }

  get marksVersion() {
    return this.#marksVersion;
  }

  /*
    The page is about to hand its log over, and reports an empty one before the
    log arrives. The changes count on in between. The answer undoes that, for a
    page that never handed it over.
  */
  expectLog(): () => void {
    const before = this.#inEngine;
    this.#inEngine ||= this.inPage;
    return () => {
      if (!this.#waiting.length) this.#inEngine = before;
    };
  }

  /** The page handed this over, and does not have it any more. */
  takeLog(log: string) {
    if (operationsOf(log).length) this.#waiting.push(log);
  }

  /** `count` is what the page holds. After an erase it can be 0. */
  countMarks(count: number) {
    this.#marksVersion++;
    this.#marks = this.#marksSaved || count > 0;
  }

  /*
    Puts what was handed over into the engine, and gives the operations it
    took. `refused` says that it did not take all of them.
  */
  applyTo(doc: Document): { ops: SheetOp[]; refused: boolean } {
    if (this.#broken) throw this.#broken;
    const ops: SheetOp[] = [];
    while (this.#waiting.length) {
      this.#inEngine = true;
      const log = this.#waiting[0];
      let taken: SheetOp[];
      try {
        taken = applyLog(doc, log);
      } catch (e) {
        if (e instanceof HalfAppliedError) this.#broken = e;
        throw e;
      }
      this.#waiting.shift();
      // Whole: a replay drops the same edits again, and gives the same ids.
      this.#applied.push(log);
      ops.push(...taken);
      if (taken.length < operationsOf(log).length) {
        // What came after was made on a page that has the refused edits.
        this.#waiting = [];
        return { ops, refused: true };
      }
    }
    return { ops, refused: false };
  }

  /** A file has what the engine holds. */
  editsSaved() {
    this.#inEngine = false;
    this.restored = false;
  }

  /** A file has the marks as they were at `version`. */
  marksSaved(version: number) {
    this.#marksSaved = true;
    this.#marks = this.#marksVersion !== version;
    this.restored = false;
  }

  /** The document opened again from a file with every change in it. */
  startAnew() {
    this.#applied = [];
    this.#marks = this.#marksSaved = false;
  }
}
