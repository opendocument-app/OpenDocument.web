import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { browserEngine } from '../../src/browser/engine';

/** Stands in for the worker with the engine. The test answers for it. */
class FakeWorker extends EventTarget {
  static made: FakeWorker[] = [];
  asked: { id: number; name: string }[] = [];
  terminate = vi.fn();

  constructor() {
    super();
    FakeWorker.made.push(this);
  }
  postMessage(call: { id: number; name: string }) {
    this.asked.push(call);
  }
  answer(said: object) {
    this.dispatchEvent(new MessageEvent('message', { data: { id: this.asked.at(-1)!.id, ...said } }));
  }
}

beforeEach(() => {
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('location', { href: 'http://localhost/' });
});
afterEach(() => void vi.unstubAllGlobals());

async function started() {
  const load = browserEngine('/odr/index.js');
  const loading = load();
  FakeWorker.made[0].answer({ value: { enums: {}, fileTypes: [] } });
  return { load, engine: await loading, worker: FakeWorker.made[0] };
}

test('starts once', async () => {
  const { load, engine } = await started();
  expect(await load()).toBe(engine);
  expect(FakeWorker.made).toHaveLength(1);
});

test('a worker that did not start gives way to another', async () => {
  const load = browserEngine('/odr/index.js');
  const loading = load();
  FakeWorker.made[0].answer({ error: { name: 'Error', message: 'no memory' } });
  await expect(loading).rejects.toThrow('no memory');
  void load().catch(() => {});
  expect(FakeWorker.made).toHaveLength(2);
});

test('an error of the engine keeps its name', async () => {
  const { engine, worker } = await started();
  const opening = engine.open(new Uint8Array(), {});
  worker.answer({ error: { name: 'WrongPassword', message: 'no' } });
  await expect(opening).rejects.toMatchObject({ name: 'WrongPassword', message: 'no' });
});

test('a stop fails what is open, and its documents wake no new engine', async () => {
  const { engine, worker } = await started();
  const opening = engine.open(new Uint8Array(), {});
  worker.answer({ value: 1 });
  const doc = await opening;
  const rendering = doc.render(0);
  engine.stop();
  await expect(rendering).rejects.toThrow('stopped');
  await expect(doc.render(0)).rejects.toThrow('stopped');
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(FakeWorker.made).toHaveLength(1);
});
