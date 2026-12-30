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

test('asks before a changed document closes', async ({ home, shown }) => {
  await home.upload('sample.odt');
  await shown.el('pen').click();
  await shown.document.getByText('A sample document').first().click();
  await shown.page.keyboard.type('Zebra');
  await expect(shown.el('save')).toBeEnabled();
  await shown.el('reset').click();
  await expect(shown.el('alert')).toContainText('never saved');
  await shown.el('reset').click();
  await expect(shown.page.locator('[data-pane]')).toHaveCount(1);
  await expect(home.el('pick')).toBeVisible();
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

test('goes to the tab that has the file', async ({ home, shown }) => {
  await home.upload('sample.odt');
  await home.el('file').setInputFiles('public/samples/sample.txt');
  await expect(tabs(shown)).toHaveCount(2);
  await home.el('file').setInputFiles('public/samples/sample.odt');
  await expect(shown.page).toHaveTitle(/^sample\.odt/);
  await expect(tabs(shown)).toHaveCount(2);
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

test.describe('in German', () => {
  test.use({ locale: 'de-DE' });
  test('speaks the language of the browser', async ({ page, home }) => {
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(home.el('pick')).not.toContainText('Open');
  });
});
