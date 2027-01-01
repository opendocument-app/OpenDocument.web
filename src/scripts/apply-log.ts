import type { Document } from '@opendocument/odr-core';
import type { EditOperation } from '@opendocument/odr-core/page';

/** An operation of a log. Those of a workbook say which sheet they are on. */
export type SheetOp = EditOperation & { sheet?: number };

/** The operations of a log, as the page writes it. */
export const operationsOf = (log: string): SheetOp[] => JSON.parse(log).ops;

/*
  Puts the operations of `log` into `doc`, and gives those that it took. The
  engine leaves out a refused operation that only sets a property or a cell.
  After any other, the rest could land in the wrong place, so it leaves that
  out too. The one operation of a plain text throws.
*/
export function applyLog(doc: Pick<Document, 'editFitting'>, log: string): SheetOp[] {
  const refused = doc.editFitting(log);
  if (refused.length) console.warn('The engine refused edits:', refused);
  const left = new Set(refused.map(({ index }) => index));
  return operationsOf(log).filter((_, i) => !left.has(i));
}
