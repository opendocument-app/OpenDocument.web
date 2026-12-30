import { expect, test as base, ViewerPage } from './viewer';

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

test.describe('in German', () => {
  test.use({ locale: 'de-DE' });
  test('speaks the language of the browser', async ({ page, home }) => {
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(home.el('pick')).not.toContainText('Open');
  });
});
