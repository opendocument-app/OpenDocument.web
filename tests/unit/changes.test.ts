import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Changes } from '../../src/scripts/viewer/changes';

const log = (...ops: string[]) => JSON.stringify({ version: 3, ops: ops.map((op) => ({ op })) });

/** An engine that leaves out the operations in `refused`. */
function engine(...refused: string[]) {
  const editFitting = vi.fn(async (text: string) =>
    (JSON.parse(text).ops as { op: string }[]).flatMap(({ op }, index) =>
      refused.includes(op) ? [{ index, op, message: 'no' }] : [],
    ),
  );
  return { editFitting };
}

describe('Changes', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

  it('is dirty from the first edit until a file has it', async () => {
    const changes = new Changes();
    expect(changes.dirty).toBe(false);
    changes.inPage = true;
    changes.expectLog();
    // The page reports its empty log before the full one arrives.
    changes.inPage = false;
    expect(changes.dirty).toBe(true);
    changes.takeLog(log('setText'));
    await changes.applyTo(engine());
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

  it('applies each log once, and keeps all of them for a replay', async () => {
    const changes = new Changes();
    const doc = engine();
    changes.takeLog(log('setText'));
    await changes.applyTo(doc);
    changes.takeLog(log('insertRows'));
    expect(changes.applied).toBe(1);
    expect(await changes.applyTo(doc)).toEqual({ ops: [{ op: 'insertRows' }], refused: false });
    expect(doc.editFitting).toHaveBeenCalledTimes(2);
    expect(changes.logs).toEqual([log('setText'), log('insertRows')]);
  });

  it('drops the logs after a refused operation', async () => {
    const changes = new Changes();
    changes.takeLog(log('insertRows'));
    changes.takeLog(log('setText'));
    expect(await changes.applyTo(engine('insertRows'))).toEqual({ ops: [], refused: true });
    expect(changes.logs).toEqual([log('insertRows')]);
  });

  it('keeps a log that the engine failed on', async () => {
    const changes = new Changes();
    changes.takeLog(log('insertRows'));
    const broken = { editFitting: () => Promise.reject(new Error('crash')) };
    await expect(changes.applyTo(broken)).rejects.toThrow('crash');
    expect(changes.dirty).toBe(true);
    expect(changes.logs).toEqual([log('insertRows')]);
  });

  it('keeps a log that comes while the engine works', async () => {
    const changes = new Changes();
    changes.takeLog(log('setText'));
    const applied = changes.applyTo({
      editFitting: async () => {
        if (changes.logs.length === 1) changes.takeLog(log('insertRows'));
        return [];
      },
    });
    expect((await applied).ops).toEqual([{ op: 'setText' }, { op: 'insertRows' }]);
    expect(changes.applied).toBe(2);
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
