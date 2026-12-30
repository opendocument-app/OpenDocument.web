export type SheetOp = { op: string; sheet?: number };

/* The operations that the engine cannot take back. A log that is refused after
   one of them would leave the document half changed. */
const LASTING_OPS = ['deleteRows', 'deleteColumns', 'setListStart'];

/*
  Puts the operations of `log` into `doc`, and gives those that it took. The
  engine takes a log whole or not at all, so after a refusal they go in one by
  one. A refused operation that only sets a property or a cell is left out
  alone. After any other, the rest could land in the wrong place, so it is
  left out too.
*/
export function applyLog(doc: any, log: string): SheetOp[] {
  const { version, ops }: { version: number; ops: SheetOp[] } = JSON.parse(log);
  if (!ops.some((o) => LASTING_OPS.includes(o.op))) {
    try {
      doc.edit(log);
      return ops;
    } catch (e: any) {
      // An engine that crashed, or that could not take the log back, or the one
      // operation of a plain text.
      if (e?.name === 'RuntimeError' || /could not be taken back/.test(e?.message)) throw e;
      if (ops.some((o) => o.op === 'setContent')) throw e;
      console.warn(e);
    }
  }
  const kept: SheetOp[] = [];
  for (const op of ops) {
    try {
      doc.edit(JSON.stringify({ version, ops: [op] }));
      kept.push(op);
    } catch (e: any) {
      if (e?.name === 'RuntimeError') throw e;
      console.warn(e);
      if (!op.op.startsWith('set') || op.op === 'setText') break;
    }
  }
  return kept;
}
