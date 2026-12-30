import type { Document } from '@opendocument/odr-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HalfAppliedError } from '../../src/scripts/apply-log';
import { Changes } from '../../src/scripts/viewer/changes';

const log = (...ops: string[]) => JSON.stringify({ version: 3, ops: ops.map((op) => ({ op })) });

/** An engine that refuses the operations in `refused`. */
function engine(refused: string[] = [], message = 'no') {
  const edit = vi.fn((text: string) => {
    if (JSON.parse(text).ops.some((o: { op: string }) => refused.includes(o.op))) throw new Error(message);
  });
  return { edit } as unknown as Document & { edit: typeof edit };
}

describe('Changes', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

  it('is dirty from the first edit until a file has it', () => {
    const changes = new Changes();
    expect(changes.dirty).toBe(false);
    changes.inPage = true;
    changes.expectLog();
    // The page reports its empty log before the full one arrives.
    changes.inPage = false;
    expect(changes.dirty).toBe(true);
    changes.takeLog(log('setText'));
    changes.applyTo(engine());
    expect(changes.dirty).toBe(true);
    changes.editsSaved();
    expect(changes.dirty).toBe(false);
  });

  it('takes the expectation back where no log came', () => {
    const changes = new Changes();
    const keepsLog = changes.expectLog();
    changes.inPage = true;
    keepsLog();
    changes.inPage = false;
    expect(changes.dirty).toBe(false);
  });

  it('does not count an empty log', () => {
    const changes = new Changes();
    changes.takeLog(log());
    expect(changes.dirty).toBe(false);
    expect(changes.logs).toEqual([]);
  });

  it('applies each log once, and keeps all of them for a replay', () => {
    const changes = new Changes();
    const doc = engine();
    changes.takeLog(log('setText'));
    changes.applyTo(doc);
    changes.takeLog(log('insertRows'));
    expect(changes.applied).toBe(1);
    expect(changes.applyTo(doc)).toEqual({ ops: [{ op: 'insertRows' }], refused: false });
    expect(doc.edit).toHaveBeenCalledTimes(2);
    expect(changes.logs).toEqual([log('setText'), log('insertRows')]);
  });

  it('drops the logs after a refused operation', () => {
    const changes = new Changes();
    changes.takeLog(log('insertRows'));
    changes.takeLog(log('setText'));
    expect(changes.applyTo(engine(['insertRows']))).toEqual({ ops: [], refused: true });
    expect(changes.logs).toEqual([log('insertRows')]);
  });

  it('never goes on from half of a log', () => {
    const changes = new Changes();
    changes.takeLog(log('insertRows'));
    expect(() => changes.applyTo(engine(['insertRows'], 'the edit could not be taken back'))).toThrow(HalfAppliedError);
    const healthy = engine();
    expect(() => changes.applyTo(healthy)).toThrow(HalfAppliedError);
    expect(healthy.edit).not.toHaveBeenCalled();
  });

  it('counts a mark made during a save, and one taken back after it', () => {
    const changes = new Changes();
    changes.countMarks(1);
    const { marksVersion } = changes;
    changes.countMarks(2);
    changes.marksSaved(marksVersion);
    expect(changes.dirty).toBe(true);
    changes.marksSaved(changes.marksVersion);
    expect(changes.dirty).toBe(false);
    changes.countMarks(0);
    expect(changes.dirty).toBe(true);
  });
});
