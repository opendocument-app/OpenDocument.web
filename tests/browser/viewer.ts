import { readFile } from 'node:fs/promises';
import { expect, test as base, type Download, type Locator, type Page } from '@playwright/test';
import { Odr } from '@opendocument/odr-core';

/** A file from the samples, or one made for the test. */
export type Upload = string | { name: string; bytes: Uint8Array };

/** The viewer of a page, by the attributes its script finds it by. */
export class ViewerPage {
  constructor(
    readonly page: Page,
    readonly root: Locator = page.locator('body'),
  ) {}

  el(name: string, value?: string) {
    return this.root.locator(value === undefined ? `[data-viewer-${name}]` : `[data-viewer-${name}="${value}"]`);
  }

  get document() {
    return this.root.locator('[data-viewer-frame-host] iframe').contentFrame();
  }

  async upload(file: Upload) {
    await this.el('file').first().setInputFiles(
      typeof file === 'string'
        ? `public/samples/${file}`
        : { name: file.name, mimeType: '', buffer: Buffer.from(file.bytes) },
    );
  }

  async open(file: Upload) {
    await this.upload(file);
    await this.ready(typeof file === 'string' ? file : file.name);
  }

  /** The document shows, and its page has said what it can do. */
  async ready(name: string) {
    await expect(this.el('filename')).toHaveText(name);
    await expect(this.el('zoom')).toBeVisible();
  }

  /** Opens a popup with its button. Until the popup is painted, Chrome can
      give a press on it to the frame that is under it. */
  async openPopup(button: Locator) {
    await button.click();
    await this.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }

  /** Types into the document where it says `at`. The pen is down. */
  async typeAt(at: string, text: string) {
    await this.document.getByText(at).first().click();
    await this.page.keyboard.type(text);
  }

  /** How many checkpoints this browser has. */
  checkpoints = () =>
    this.page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const request = indexedDB.open('odr-checkpoints');
          request.onsuccess = () => {
            const count = request.result.transaction('about').objectStore('about').count();
            count.onsuccess = () => resolve(count.result);
          };
        }),
    );

  /** Answers the question about changes that were never saved. */
  async answer(label: 'Save' | 'Discard' | 'Cancel') {
    await expect(this.el('alert')).toContainText('never saved');
    await this.el('alert').getByRole('button', { name: label, exact: true }).click();
  }

  async save(): Promise<Uint8Array> {
    const [download] = await Promise.all([this.page.waitForEvent('download'), this.el('save').click()]);
    return bytesOf(download);
  }
}

export const bytesOf = async (download: Download) => new Uint8Array(await readFile(await download.path()));

let engine: Promise<Odr> | undefined;
export const loadEngine = () => (engine ??= Odr.load());

/** The text of a saved file, as the engine reads it. */
export async function textOf(bytes: Uint8Array, name: string, password?: string) {
  const doc = (await loadEngine()).open(bytes, { name });
  try {
    if (password !== undefined) doc.decrypt(password);
    return doc.text();
  } finally {
    doc.close();
  }
}

/** A test that fails on an error the page did not catch. */
export const test = base.extend<{ viewer: ViewerPage }>({
  viewer: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/tryit');
    await use(new ViewerPage(page));
    expect(errors).toEqual([]);
  },
});
export { expect };
