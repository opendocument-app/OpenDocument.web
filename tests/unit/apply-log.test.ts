import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLog } from '../../src/scripts/apply-log';

const log = (ops: object[], version = 3) => JSON.stringify({ version, ops });

/** A document that refuses the operations named in `refused`, and takes a log
    whole or not at all. */
function documentRefusing(...refused: string[]) {
  const applied: string[] = [];
  const versions: number[] = [];
  return {
    applied,
    versions,
    edit(text: string) {
      const { version, ops } = JSON.parse(text);
      versions.push(version);
      const bad = ops.find((o: { op: string }) => refused.includes(o.op));
      if (bad) throw new Error(`refused ${bad.op}`);
      applied.push(...ops.map((o: { op: string }) => o.op));
    },
  };
}

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

describe('applyLog', () => {
  it('applies a log that is taken in one go', () => {
    const doc = documentRefusing();
    const ops = [{ op: 'setText' }, { op: 'setCell', sheet: 1 }];
    expect(applyLog(doc as any, log(ops))).toEqual(ops);
    expect(doc.versions).toHaveLength(1);
  });

  it('leaves out only a refused operation that sets a property', () => {
    const doc = documentRefusing('setTextStyle');
    applyLog(doc as any, log([{ op: 'setText' }, { op: 'setTextStyle' }, { op: 'insertText' }]));
    expect(doc.applied).toEqual(['setText', 'insertText']);
  });

  it('leaves out what follows any other refused operation', () => {
    const doc = documentRefusing('insertText');
    applyLog(doc as any, log([{ op: 'setText' }, { op: 'insertText' }, { op: 'setTextStyle' }]));
    expect(doc.applied).toEqual(['setText']);
  });

  it('takes a log with an operation that cannot be undone one by one', () => {
    const doc = documentRefusing();
    applyLog(doc as any, log([{ op: 'setText' }, { op: 'deleteRows' }]));
    expect(doc.versions).toHaveLength(2);
  });

  it('keeps the version of the log', () => {
    const doc = documentRefusing('setTextStyle');
    applyLog(doc as any, log([{ op: 'setText' }, { op: 'setTextStyle' }], 7));
    expect(new Set(doc.versions)).toEqual(new Set([7]));
  });

  it('throws where the engine crashed', () => {
    const crash = Object.assign(new Error('unreachable'), { name: 'RuntimeError' });
    const doc = { edit: () => { throw crash; } };
    expect(() => applyLog(doc as any, log([{ op: 'setText' }]))).toThrow(crash);
  });
});
