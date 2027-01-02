import { expect, test, vi } from 'vitest';
import { makeCheckpoint } from '../../src/browser/make-checkpoint';

const BYTES = new Uint8Array([1]);
const LOG = JSON.stringify({ version: 3, ops: [{ op: 'setCell' }] });
const job = { name: 'a.ods', edits: [LOG], done: 0, marks: null, password: null };

/** An engine with one document, which does what `own` says. */
function engineWith(own: object = {}) {
  const document = {
    decrypt: () => {},
    editFitting: () => [],
    save: vi.fn(() => BYTES),
    isPasswordEncrypted: () => true,
    close: () => {},
    ...own,
  };
  return { engine: { open: () => document, create: () => document } as any, document };
}

test('the changes of a document with a password keep it', () => {
  const { engine, document } = engineWith();
  makeCheckpoint(engine, BYTES, { ...job, password: 'secret' });
  expect(document.save).toHaveBeenCalledExactlyOnceWith('secret');
});

test('they are never kept in the clear', () => {
  const { engine } = engineWith({ isPasswordEncrypted: () => false });
  expect(() => makeCheckpoint(engine, BYTES, { ...job, password: 'secret' })).toThrow('not encrypted');
});

test('says where changes are missing that the user does not know of', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const refuses = { editFitting: () => [{ index: 0, op: 'setCell', message: 'refused' }] };
  expect(makeCheckpoint(engineWith().engine, BYTES, job).whole).toBe(true);
  expect(makeCheckpoint(engineWith(refuses).engine, BYTES, job).whole).toBe(false);
  // The engine of the page refused them too, so the user was told.
  expect(makeCheckpoint(engineWith(refuses).engine, BYTES, { ...job, done: 1 }).whole).toBe(true);
});
