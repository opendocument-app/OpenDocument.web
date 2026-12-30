import { expect, test } from './viewer';

test('searches the document', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('find-open').click();
  await viewer.el('find-text').fill('document');
  await expect(viewer.el('find-count')).toContainText(/^1 of \d+/);
  await viewer.el('find-text').press('Enter');
  await expect(viewer.el('find-count')).toContainText(/^2 of/);
  await viewer.el('find-text').fill('no such words');
  await expect(viewer.el('find-count')).toHaveText('No hits');
  await viewer.el('find-text').press('Escape');
  await expect(viewer.el('find')).toBeHidden();
});

test('zooms in steps and back to the fit', async ({ viewer }) => {
  await viewer.open('sample.pdf');
  const level = viewer.el('zoom-level');
  const fit = (await level.textContent())!;
  await viewer.el('zoom-in').click();
  await expect(level).not.toHaveText(fit);
  await level.click();
  await expect(level).toHaveText(fit);
});

test('opens the next text at the size picked last', async ({ viewer }) => {
  await viewer.open('sample.odt');
  // Chrome can give a press on a popup that has just opened to the frame
  // under it, which closes the popup.
  await expect(async () => {
    if (await viewer.el('scale').isHidden()) await viewer.el('scale-open').click();
    await viewer.el('scale-step', '1').click({ timeout: 500 });
    await expect(viewer.el('scale-level')).toHaveText('115%', { timeout: 500 });
  }).toPass();
  await viewer.page.keyboard.press('Escape');
  await expect(viewer.el('scale')).toBeHidden();
  await viewer.page.reload();
  await viewer.open('sample.docx');
  await viewer.el('scale-open').click();
  await expect(viewer.el('scale-level')).toHaveText('115%');
  await viewer.el('scale-level').click();
  await expect(viewer.el('scale-level')).toHaveText('100%');
});

test('shows a text page by page', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('paged').click();
  await expect(viewer.el('page-turn')).toBeVisible();
  await expect(viewer.el('page-number')).toHaveText(/^1 \/ \d+$/);
  await expect(viewer.el('paged')).toHaveAttribute('aria-pressed', 'true');
  await viewer.el('paged').click();
  await expect(viewer.el('page-turn')).toBeHidden();
});

test('presents the slides', async ({ viewer }) => {
  await viewer.open('sample.odp');
  await viewer.el('present').click();
  await expect(viewer.el('present-stop')).toBeVisible();
  // Escape does this in a full screen, where the browser keeps the key.
  await expect.poll(() => viewer.page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await viewer.page.evaluate(() => document.exitFullscreen());
  await expect(viewer.el('present-stop')).toBeHidden();
});

test('speaks the language of the page', async ({ viewer }) => {
  await viewer.page.goto('/de/tryit');
  await viewer.open('sample.odt');
  await expect(viewer.el('pen')).toHaveAttribute('aria-label', 'Dieses Dokument bearbeiten');
});

test('takes its keys and presses from the document', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.document.getByText('A sample document').first().click();
  await viewer.page.keyboard.press('ControlOrMeta+f');
  await expect(viewer.el('find')).toBeVisible();
  await viewer.document.getByText('A sample document').first().click();
  await viewer.page.keyboard.press('Escape');
  await expect(viewer.el('find')).toBeHidden();
  await viewer.el('pen').click();
  await viewer.el('palette-open', 'color').click();
  await expect(viewer.el('palette')).toBeVisible();
  await viewer.document.getByText('A sample document').first().click();
  await expect(viewer.el('palette')).toBeHidden();
  await viewer.page.keyboard.press('Escape');
  await expect(viewer.el('strip')).toBeHidden();
});

test('keeps a text page by page over an edit', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('paged').click();
  await expect(viewer.el('page-turn')).toBeVisible();
  await viewer.el('pen').click();
  await expect(viewer.el('paged')).toBeHidden();
  await viewer.document.getByText('A sample document').first().click();
  await viewer.page.keyboard.type('Zebra');
  await viewer.save();
  await viewer.el('pen').click();
  await viewer.el('paged').click();
  await expect(viewer.el('page-turn')).toBeHidden();
  await expect(viewer.document.getByText('Zebra')).not.toHaveCount(0);
});
