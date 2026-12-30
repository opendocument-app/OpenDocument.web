import { readFile } from 'node:fs/promises';
import { bytesOf, expect, loadEngine, test, textOf } from './viewer';

const SAMPLES = [
  'odt', 'ods', 'odp', 'odg', 'pdf', 'docx', 'xlsx', 'pptx', 'doc',
  'xls', 'ppt', 'csv', 'txt', 'rtf', 'pages', 'numbers', 'key', 'md',
];

for (const ext of SAMPLES) {
  test(`opens the ${ext} sample`, async ({ viewer }) => {
    await viewer.el('sample', `/samples/sample.${ext}`).click();
    await viewer.ready(`sample.${ext}`);
    await expect(viewer.el('alert')).toBeHidden();
  });
}

test('closes a document', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('reset').click();
  await expect(viewer.el('panel')).toBeVisible();
  await expect(viewer.el('actions')).toBeVisible();
  await expect(viewer.el('pen')).toBeHidden();
});

test('says that a file is no document', async ({ viewer }) => {
  await viewer.upload({ name: 'noise.bin', bytes: new Uint8Array([0, 1, 2, 3]) });
  await expect(viewer.el('status')).toContainText('noise.bin');
  await expect(viewer.el('actions')).toBeVisible();
});

test('says that a dropped folder cannot be read', async ({ viewer }) => {
  const drop = await viewer.page.context().newCDPSession(viewer.page);
  const data = { items: [], files: [`${process.cwd()}/tests`], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await drop.send('Input.dispatchDragEvent', { type, x: 400, y: 400, data });
  }
  await expect(viewer.el('status')).toHaveText('tests could not be read');
  await expect(viewer.el('actions')).toBeVisible();
});

test('keeps a file that was opened while a sample was on its way', async ({ viewer }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await viewer.page.route('**/samples/sample.odt', async (route) => {
    await held;
    await route.continue();
  });
  await viewer.el('sample', '/samples/sample.odt').click();
  await viewer.open('sample.txt');
  const arrived = viewer.page.waitForResponse('**/samples/sample.odt');
  release();
  await (await arrived).finished();
  await viewer.page.waitForTimeout(500);
  await expect(viewer.el('filename')).toHaveText('sample.txt');
});

test('asks for a password until it is right, and saves with it', async ({ viewer }) => {
  const plain = (await loadEngine()).open(new Uint8Array(await readFile('public/samples/sample.odt')), {});
  const bytes = plain.save('secret');
  plain.close();

  await viewer.upload({ name: 'locked.odt', bytes });
  await viewer.el('password-input').fill('wrong');
  await viewer.el('password-input').press('Enter');
  await expect(viewer.el('status')).toHaveText('That password is not correct');
  await viewer.el('password-input').fill('secret');
  await viewer.el('password-input').press('Enter');
  await viewer.ready('locked.odt');

  await viewer.el('pen').click();
  await viewer.document.getByText('A sample document').first().click();
  await viewer.page.keyboard.type('Zebra');
  const saved = await viewer.save();
  await expect(textOf(saved, 'locked.odt')).rejects.toThrow();
  expect(await textOf(saved, 'locked.odt', 'secret')).toContain('Zebra');
});

test('cancels the password', async ({ viewer }) => {
  const plain = (await loadEngine()).open(new Uint8Array(await readFile('public/samples/sample.odt')), {});
  const bytes = plain.save('secret');
  plain.close();
  await viewer.upload({ name: 'locked.odt', bytes });
  await viewer.el('password-cancel').click();
  await expect(viewer.el('actions')).toBeVisible();
  await expect(viewer.el('password')).toBeHidden();
});

test('opens and saves the files of an archive', async ({ viewer }) => {
  const archive = { name: 'archive.zip', bytes: new Uint8Array(await readFile('tests/fixtures/archive.zip')) };
  await viewer.open(archive);
  const entry = (name: string) => viewer.document.locator(`.odr-files a[href="${name}"]`);

  const [download] = await Promise.all([
    viewer.page.waitForEvent('download'),
    entry('notes.txt').and(viewer.document.locator('[download]')).click(),
  ]);
  expect(await bytesOf(download)).toEqual(new Uint8Array(await readFile('public/samples/sample.txt')));

  await entry('blob.bin').and(viewer.document.locator(':not([download])')).click();
  await expect(viewer.el('alert')).toContainText('blob.bin');

  await entry('letter.odt').and(viewer.document.locator(':not([download])')).click();
  await viewer.ready('letter.odt');
  await viewer.el('up').click();
  await viewer.ready('archive.zip');
  await expect(viewer.el('up')).toBeHidden();
});
