import { readFile } from 'node:fs/promises';
import { expect, test as base, textOf, ViewerPage } from './viewer';

const german = JSON.parse(await readFile('viewer/src/strings/de.json', 'utf8'));

/** `/web`: the start screen, and the pane of the document that shows. */
const test = base.extend<{ home: ViewerPage; shown: ViewerPage }>({
  home: async ({ page }, use) => {
    await page.goto('/web');
    await use(new ViewerPage(page, page.locator('[data-pane]').first()));
  },
  shown: async ({ page }, use) => use(new ViewerPage(page, page.locator('[data-pane][data-active]'))),
});

const tabs = (viewer: ViewerPage) => viewer.root.locator('[data-viewer-tabs]').getByRole('tab');

test('opens each file in a tab', async ({ home, shown }) => {
  await home.upload('sample.odt');
  await expect(shown.el('zoom')).toBeVisible();
  await expect(shown.page).toHaveTitle(/^sample\.odt/);
  await home.el('file').setInputFiles('public/samples/sample.pdf');
  await expect(tabs(shown)).toHaveCount(2);
  await expect(shown.page).toHaveTitle(/^sample\.pdf/);
  await tabs(shown).first().click();
  await expect(shown.page).toHaveTitle(/^sample\.odt/);

  // One that is open already has its tab.
  await home.el('file').setInputFiles('public/samples/sample.pdf');
  await expect(shown.page).toHaveTitle(/^sample\.pdf/);
  await expect(tabs(shown)).toHaveCount(2);
});

test('says on the start screen what did not open', async ({ home, shown }) => {
  await home.upload({ name: 'noise.bin', bytes: new Uint8Array([0, 1, 2]) });
  await expect(shown.el('status')).toContainText('noise.bin');
  await expect(shown.page.locator('[data-pane]')).toHaveCount(1);
});

test('starts an empty document from a shortcut', async ({ page, shown }) => {
  await page.goto('/web?new=ods');
  await expect(shown.el('strip')).toBeVisible();
  await expect(page).toHaveTitle(/^Untitled\.ods/);
  expect(new URL(page.url()).search).toBe('');
});

test('opens a document without a network', async ({ page, context, home, shown }) => {
  await expect(home.el('pick')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.goto('/web?new=odt');
  await expect(shown.el('strip')).toBeVisible({ timeout: 15_000 });
});

test('asks before a changed document closes', async ({ home, shown }) => {
  await home.upload('sample.odt');
  await shown.el('pen').click();
  await shown.typeAt('A sample document', 'Zebra');
  await expect(shown.el('save')).toBeEnabled();
  await shown.el('reset').click();
  await shown.answer('Discard');
  await expect(shown.page.locator('[data-pane]')).toHaveCount(1);
  await expect(home.el('pick')).toBeVisible();
});

test('brings up the document it asks about', async ({ home, shown, page }) => {
  await home.upload('sample.odt');
  await shown.el('pen').click();
  await shown.typeAt('A sample document', 'Zebra');
  await expect(shown.el('save')).toBeEnabled();
  await home.el('file').setInputFiles('public/samples/sample.pdf');
  await expect(page).toHaveTitle(/^sample\.pdf/);
  // The tab shows it under the pointer.
  await tabs(shown).first().hover();
  await shown.root.getByRole('button', { name: /^Close: sample\.odt/ }).click();
  await expect(page).toHaveTitle(/^sample\.odt/);
  await shown.answer('Cancel');
  await expect(tabs(shown)).toHaveCount(2);
});

test('closes a document once, however often it is asked to', async ({ home, shown, page }) => {
  await home.upload('sample.odt');
  await shown.el('pen').click();
  await expect(shown.el('strip')).toBeVisible();
  // The second press comes while the page is still asked for its edits.
  await shown.el('reset').evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await expect(page.locator('[data-pane]')).toHaveCount(1);
  await expect(home.el('pick')).toBeVisible();
  await expect(page).not.toHaveTitle(/^sample\.odt/);
});

test('opens the original beside the one that was saved as a download', async ({ home, shown, page }) => {
  // As in a browser that cannot ask for a place.
  await page.evaluate(() => void delete (window as any).showSaveFilePicker);
  await home.upload('sample.odt');
  await shown.el('pen').click();
  await shown.typeAt('A sample document', 'Zebra');
  await shown.save();
  await expect(shown.el('save')).toBeDisabled();
  await home.el('file').setInputFiles('public/samples/sample.odt');
  await expect(tabs(shown)).toHaveCount(2);
});

test('shows two documents side by side', async ({ home, shown, page }) => {
  await home.upload('sample.odt');
  await home.el('file').setInputFiles('public/samples/sample.txt');
  await expect(tabs(shown)).toHaveCount(2);
  await page.getByRole('button', { name: 'side by side' }).click();
  await expect(page.locator('[data-shell]')).toHaveAttribute('data-split', '');
  await page.locator('[data-pane=left] iframe').contentFrame().getByText('A sample document').first().click();
  await expect(page).toHaveTitle(/^sample\.odt/);
});

test('lists the open documents on a phone', async ({ home, shown, page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await home.upload('sample.odt');
  await shown.ready('sample.odt');
  for (const name of ['sample.csv', 'sample.txt']) {
    await home.el('file').setInputFiles(`public/samples/${name}`);
    await shown.ready(name);
  }
  await shown.root.getByRole('button', { name: '3', exact: true }).click();
  const list = page.getByRole('dialog', { name: 'Open documents' });
  const closers = list.getByRole('button', { name: /^Close: / });
  await expect(closers).toHaveCount(3);
  await list.getByRole('button', { name: /^Close: sample\.odt/ }).click();
  await expect(closers).toHaveCount(2);
  await list.getByRole('button', { name: /^sample\.csv/ }).click();
  await expect(page).toHaveTitle(/^sample\.csv/);
  await expect(list).toBeHidden();
});

/*
  Files on a disk that only this browser has. The handles are real ones; only
  the dialogs of the browser are not, as nobody is there to answer them.
*/
const disk = test.extend<{ file(name: string): Promise<Uint8Array>; overwrite(name: string, text: string): Promise<void> }>({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      const handle = async (name: string) => (await navigator.storage.getDirectory()).getFileHandle(name, { create: true });
      Object.assign(window, {
        async showOpenFilePicker() {
          const picked = await handle('letter.odt');
          const writable = await picked.createWritable();
          await writable.write(await (await fetch('/samples/sample.odt')).blob());
          await writable.close();
          return [picked];
        },
        showSaveFilePicker: () => handle('new.odt'),
      });
    });
    await use(page);
  },
  file: async ({ page }, use) =>
    use(async (name) => {
      const bytes = await page.evaluate(async (name) => {
        const handle = await (await navigator.storage.getDirectory()).getFileHandle(name);
        return [...new Uint8Array(await (await handle.getFile()).arrayBuffer())];
      }, name);
      return new Uint8Array(bytes);
    }),
  /** As another program does. */
  overwrite: async ({ page }, use) =>
    use((name, text) =>
      page.evaluate(async ([name, text]) => {
        const handle = await (await navigator.storage.getDirectory()).getFileHandle(name);
        const writable = await handle.createWritable();
        await writable.write(text);
        await writable.close();
      }, [name, text]),
    ),
});

disk.describe('with files on the disk', () => {
  disk('saves to the file it opened', async ({ home, shown, page, file }) => {
    let downloads = 0;
    page.on('download', () => downloads++);
    await home.el('pick').click();
    await shown.ready('letter.odt');
    await shown.el('pen').click();
    for (const [at, word] of [['A sample document', 'Zebra'], ['What you are looking at', 'Quagga']]) {
      await shown.typeAt(at, word);
      await shown.el('save').click();
      await expect(shown.el('save')).toBeDisabled();
      await expect.poll(async () => textOf(await file('letter.odt'), 'letter.odt')).toContain(word);
    }
    expect(downloads).toBe(0);
  });

  disk('stays open where a save before the close fails', async ({ home, shown, file, overwrite }) => {
    await home.el('pick').click();
    await shown.ready('letter.odt');
    await shown.el('pen').click();
    await shown.typeAt('A sample document', 'Zebra');
    await expect(shown.el('save')).toBeEnabled();
    await overwrite('letter.odt', 'theirs');
    await shown.el('reset').click();
    await shown.answer('Save');
    await expect(shown.el('alert')).toContainText('letter.odt has changed');
    await expect(shown.el('filename')).toHaveText('letter.odt');
    expect(new TextDecoder().decode(await file('letter.odt'))).toBe('theirs');
  });

  disk('downloads where the file cannot be written', async ({ home, shown, page, file }) => {
    await home.el('pick').click();
    await shown.ready('letter.odt');
    await page.evaluate(() => {
      FileSystemFileHandle.prototype.createWritable = () => Promise.reject(new DOMException('', 'NotAllowedError'));
    });
    await shown.el('pen').click();
    await shown.typeAt('A sample document', 'Zebra');
    expect(await textOf(await shown.save(), 'letter.odt')).toContain('Zebra');
    expect(await textOf(await file('letter.odt'), 'letter.odt')).not.toContain('Zebra');
  });

  disk('leaves a file alone that another program changed', async ({ home, shown, file, overwrite }) => {
    await home.el('pick').click();
    await shown.ready('letter.odt');
    await shown.el('pen').click();
    await shown.typeAt('A sample document', 'Zebra');
    await overwrite('letter.odt', 'theirs');
    await shown.el('save').click();
    await expect(shown.el('alert')).toContainText('letter.odt has changed');
    expect(new TextDecoder().decode(await file('letter.odt'))).toBe('theirs');

    // The changes are still there, and go to another place.
    await shown.el('save').click();
    await expect(shown.el('filename')).toHaveText('new.odt');
    await expect.poll(async () => textOf(await file('new.odt'), 'new.odt')).toContain('Zebra');
    expect(new TextDecoder().decode(await file('letter.odt'))).toBe('theirs');

    // That file is its own now, until another program changes it too.
    await shown.typeAt('What you are looking at', 'Quagga');
    await overwrite('new.odt', 'theirs');
    await shown.el('save').click();
    await expect(shown.el('alert')).toContainText('new.odt has changed');
  });

  disk('downloads where the file cannot be read, and still knows it', async ({ home, shown, page, file, overwrite }) => {
    await home.el('pick').click();
    await shown.ready('letter.odt');
    await shown.el('pen').click();
    await shown.typeAt('A sample document', 'Zebra');
    await overwrite('letter.odt', 'theirs');
    await page.evaluate(() => {
      const { getFile } = FileSystemFileHandle.prototype;
      FileSystemFileHandle.prototype.getFile = () => Promise.reject(new DOMException('', 'NotReadableError'));
      Object.assign(window, { readAgain: () => (FileSystemFileHandle.prototype.getFile = getFile) });
    });
    expect(await textOf(await shown.save(), 'letter.odt')).toContain('Zebra');
    await page.evaluate(() => void (window as any).readAgain());
    expect(new TextDecoder().decode(await file('letter.odt'))).toBe('theirs');
    await shown.typeAt('What you are looking at', 'Quagga');
    await shown.el('save').click();
    await expect(shown.el('alert')).toContainText('letter.odt has changed');
    expect(new TextDecoder().decode(await file('letter.odt'))).toBe('theirs');
  });

  disk('asks once where a new document goes', async ({ page, shown, file }) => {
    await page.goto('/web?new=odt');
    await shown.ready('Untitled.odt');
    await shown.document.locator('x-p').first().click();
    await page.keyboard.type('Zebra');
    await page.evaluate(() => {
      const pick = (window as any).showSaveFilePicker;
      let asked = 0;
      (window as any).showSaveFilePicker = () => {
        asked++;
        if (asked === 1) return Promise.reject(new DOMException('', 'AbortError'));
        if (asked === 2) return pick();
        throw new Error('asked again');
      };
    });
    // Given up: nothing is saved, and the change is still there to save.
    await shown.el('save').click();
    await expect(shown.el('save')).toBeEnabled();
    await expect(shown.el('filename')).toHaveText('Untitled.odt');
    await shown.el('save').click();
    await expect(shown.el('filename')).toHaveText('new.odt');
    await expect(shown.el('save')).toBeDisabled();
    // The paragraph is as wide as the page, so this is after its text.
    await shown.document.locator('x-p').first().click();
    await page.keyboard.type('Quagga');
    await shown.el('save').click();
    await expect(shown.el('save')).toBeDisabled();
    await expect.poll(async () => textOf(await file('new.odt'), 'new.odt')).toMatch(/Zebra.*Quagga/s);
  });
});

test.describe('in German', () => {
  test.use({ locale: 'de-DE' });
  test('speaks the language of the browser', async ({ page, home }) => {
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(home.el('pick')).toHaveText(german.shell.openFile);
  });
});
