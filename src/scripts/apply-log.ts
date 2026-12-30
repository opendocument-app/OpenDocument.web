import type { Document } from '@opendocument/odr-core';
import type { EditOperation } from '@opendocument/odr-core/page';

/** An operation of a log. Those of a workbook say which sheet they are on. */
export type SheetOp = EditOperation & { sheet?: number };

/** The operations of a log, as the page writes it. */
export const operationsOf = (log: string): SheetOp[] => JSON.parse(log).ops;

/** The engine took a part of a log and could not take it back, so what it
    holds is not what the page shows. */
export class HalfAppliedError extends Error {}

/* The operations that the engine cannot take back. A log that is refused after
   one of them would leave the document half changed. */
const LASTING_OPS = ['deleteRows', 'deleteColumns', 'setListStart'];

/* What no operation after it can mend. The engine has no code of its own for
   a failed way back, only the message. */
function throwIfBroken(e: any) {
  if (/could not be taken back/.test(e?.message)) throw new HalfAppliedError(e.message, { cause: e });
  // The wasm crashed.
  if (e?.name === 'RuntimeError') throw e;
}

/*
  Puts the operations of `log` into `doc`, and gives those that it took. The
  engine takes a log whole or not at all, so after a refusal they go in one by
  one. A refused operation that only sets a property or a cell is left out
  alone. After any other, the rest could land in the wrong place, so it is
  left out too.
*/
export function applyLog(doc: Pick<Document, 'edit'>, log: string): SheetOp[] {
  const { version, ops }: { version: number; ops: SheetOp[] } = JSON.parse(log);
  if (!ops.some((o) => LASTING_OPS.includes(o.op))) {
    try {
      doc.edit(log);
      return ops;
    } catch (e) {
      throwIfBroken(e);
      // The one operation of a plain text.
      if (ops.some((o) => o.op === 'setContent')) throw e;
      console.warn(e);
    }
  }
  const kept: SheetOp[] = [];
  for (const op of ops) {
    try {
      doc.edit(JSON.stringify({ version, ops: [op] }));
      kept.push(op);
    } catch (e) {
      throwIfBroken(e);
      console.warn(e);
      if (!op.op.startsWith('set') || op.op === 'setText') break;
    }
  }
  return kept;
}
