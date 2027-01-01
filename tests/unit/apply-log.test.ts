import type { RefusedEdit } from '@opendocument/odr-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLog } from '../../src/scripts/apply-log';

const LOG = JSON.stringify({ version: 3, ops: [{ op: 'setText' }, { op: 'setCell', sheet: 1 }, { op: 'insertText' }] });
const documentThat = (refuses: RefusedEdit[]) => ({ editFitting: vi.fn(() => refuses) });

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

describe('applyLog', () => {
  it('gives every operation of a log that is taken whole', () => {
    const doc = documentThat([]);
    expect(applyLog(doc as any, LOG)).toEqual(JSON.parse(LOG).ops);
    expect(doc.editFitting).toHaveBeenCalledExactlyOnceWith(LOG);
  });

  it('leaves out what the engine refused', () => {
    const doc = documentThat([{ index: 1, op: 'setCell', message: 'no' }]);
    expect(applyLog(doc as any, LOG)).toEqual([{ op: 'setText' }, { op: 'insertText' }]);
  });

  it('throws where the engine does', () => {
    const crash = new Error('unreachable');
    const doc = { editFitting: () => { throw crash; } };
    expect(() => applyLog(doc as any, LOG)).toThrow(crash);
  });
});
