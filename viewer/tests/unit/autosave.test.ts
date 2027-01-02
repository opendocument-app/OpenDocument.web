import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosave, type AutosaveHost } from '../../src/document/autosave';

function hostWith(changes: Partial<AutosaveHost<string>> = {}) {
  return {
    busy: vi.fn(async () => false),
    read: vi.fn(async () => 'changes' as string | null),
    keep: vi.fn(async () => true),
    drop: vi.fn(),
    hold: vi.fn(() => () => {}),
    failed: vi.fn(),
    works: vi.fn(),
    ...changes,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => void vi.useRealTimers());

describe('autosave', () => {
  it('keeps the changes once they pause', async () => {
    const host = hostWith();
    const autosave = createAutosave(host);
    autosave.changed();
    await vi.advanceTimersByTimeAsync(4000);
    autosave.changed();
    await vi.advanceTimersByTimeAsync(4000);
    expect(host.keep).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(host.keep).toHaveBeenCalledTimes(1);
    expect(autosave.pending()).toBe(false);
  });

  it('does not wait longer than half a minute while changes go on', async () => {
    const host = hostWith();
    const autosave = createAutosave(host);
    for (let second = 0; second < 31; second++) {
      autosave.changed();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(host.keep).toHaveBeenCalledTimes(1);
  });

  it('waits for the end of a stroke', async () => {
    let busy = true;
    const host = hostWith({ busy: vi.fn(async () => busy) });
    createAutosave(host).changed();
    await vi.advanceTimersByTimeAsync(5500);
    expect(host.read).not.toHaveBeenCalled();
    busy = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(host.keep).toHaveBeenCalledTimes(1);
  });

  it('drops the checkpoint of a document that was saved', async () => {
    const host = hostWith();
    const autosave = createAutosave(host);
    autosave.changed();
    await vi.advanceTimersByTimeAsync(5000);
    autosave.forget();
    expect(host.drop).toHaveBeenCalledTimes(1);
  });

  it('leaves the checkpoint of a page that goes', async () => {
    const host = hostWith();
    const autosave = createAutosave(host);
    autosave.changed();
    await vi.advanceTimersByTimeAsync(5000);
    autosave.leave();
    expect(host.drop).not.toHaveBeenCalled();
  });

  it('says once that nothing is kept, and when it works again', async () => {
    let broken = true;
    const keep = vi.fn(async () => {
      if (broken) throw new Error('full');
      return true;
    });
    const host = hostWith({ keep });
    createAutosave(host).changed();
    await vi.advanceTimersByTimeAsync(80_000);
    expect(keep.mock.calls.length).toBeGreaterThan(1);
    expect(host.failed).toHaveBeenCalledTimes(1);
    broken = false;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(host.works).toHaveBeenCalledTimes(1);
  });
});
