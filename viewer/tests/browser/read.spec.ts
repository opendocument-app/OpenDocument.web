import { expect, loadEngine, test, textOf } from './viewer';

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
  await viewer.openPopup(viewer.el('scale-open'));
  await viewer.el('scale-step', '1').click();
  await expect(viewer.el('scale-level')).toHaveText('115%');
  await viewer.page.keyboard.press('Escape');
  await expect(viewer.el('scale')).toBeHidden();
  await viewer.page.reload();
  await viewer.open('sample.docx');
  await viewer.openPopup(viewer.el('scale-open'));
  await expect(viewer.el('scale-level')).toHaveText('115%');
  await viewer.el('scale-level').click();
  await expect(viewer.el('scale-level')).toHaveText('100%');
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
  await viewer.page.goto('/?lang=de');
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
  await viewer.openPopup(viewer.el('palette-open', 'color'));
  await expect(viewer.el('palette')).toBeVisible();
  await viewer.document.getByText('A sample document').first().click();
  await expect(viewer.el('palette')).toBeHidden();
  await viewer.page.keyboard.press('Escape');
  await expect(viewer.el('strip')).toBeHidden();
});

test('shows a text page by page, also after an edit', async ({ viewer }) => {
  await viewer.open('sample.odt');
  const paged = viewer.el('paged');
  await paged.click();
  await expect(viewer.el('page-number')).toHaveText(/^1 \/ \d+$/);
  await expect(paged).toHaveAttribute('aria-pressed', 'true');
  await viewer.el('pen').click();
  await expect(paged).toBeHidden();
  await viewer.typeAt('A sample document', 'Zebra');
  await viewer.save();
  await expect(viewer.el('save')).toBeDisabled();
  await viewer.el('pen').click();
  await expect(viewer.el('page-number')).toBeVisible();
  await paged.click();
  await expect(viewer.el('page-turn')).toBeHidden();
  await expect(viewer.document.getByText('Zebra')).not.toHaveCount(0);
});

for (const name of ['sample.odt', 'sample.docx']) {
  test(`goes on from a saved ${name} in the other layout, and keeps both`, async ({ viewer }) => {
    const { keyboard } = viewer.page;
    const change = async (at: string, word: string) => {
      await viewer.el('pen').click();
      await viewer.typeAt(at, word);
      // A paragraph and a table that the file does not have.
      await keyboard.press('Enter');
      await keyboard.type(`${word} paragraph`);
      await viewer.el('insert', 'table').click();
      await expect(viewer.el('structure')).toBeVisible();
      await keyboard.type(`${word} cell`);
    };
    const words = ['Zebra\n', 'Zebra cell', 'Okapi\n', 'Okapi paragraph', 'Okapi cell'];
    await viewer.open(name);
    await change('What you are looking at', 'Zebra');
    await viewer.save();
    await expect(viewer.el('save')).toBeDisabled();
    await viewer.el('pen').click();
    await viewer.el('paged').click();
    await expect(viewer.el('page-number')).toBeVisible();
    await change('Zebra p', 'Okapi');
    const saved = await textOf(await viewer.save(), name);
    for (const word of words) expect(saved).toContain(word);
    await expect(viewer.el('save')).toBeDisabled();
    await viewer.typeAt('Okapi cell', 'Quagga');
    await expect.poll(viewer.checkpoints, { timeout: 15_000 }).toBe(1);

    // The checkpoint is made anew from the file as it was opened.
    await viewer.page.reload();
    await viewer.el('kept').getByRole('button', { name: 'Restore' }).click();
    await viewer.ready(name);
    const restored = await textOf(await viewer.save(), name);
    for (const word of ['Zebra cell', 'Okapi paragraph', 'Quagga']) expect(restored).toContain(word);
  });
}

test('keeps the saved marks of a pdf in the other layout', async ({ viewer }) => {
  await viewer.open('sample.pdf');
  await viewer.el('pen').click();
  await viewer.document.getByText('sample', { exact: false }).first().dblclick();
  await viewer.el('tool', 'highlight').click();
  await viewer.save();
  await expect(viewer.el('save')).toBeDisabled();
  await viewer.el('pen').click();
  await viewer.el('paged').click();
  await expect(viewer.el('page-number')).toBeVisible();
  await viewer.el('pen').click();
  await viewer.document.getByText('sample', { exact: false }).first().dblclick();
  await viewer.el('tool', 'underline').click();
  const doc = (await loadEngine()).open(await viewer.save(), { name: 'sample.pdf' });
  const marks = doc.pdfDocument().pages().flatMap((p) => p.annotations()).map((a) => a.subtype());
  doc.close();
  expect(marks).toEqual(expect.arrayContaining(['Highlight', 'Underline']));
});

test('opens a link of the document in a tab of its own', async ({ viewer }) => {
  await viewer.page.context().route('https://example.org/**', (route) => route.fulfill({ body: 'outside' }));
  await viewer.open({ name: 'link.md', bytes: new TextEncoder().encode('A [way out](https://example.org/there).') });
  const [tab] = await Promise.all([
    viewer.page.context().waitForEvent('page'),
    viewer.document.getByText('way out').locator('visible=true').click(),
  ]);
  await expect(tab).toHaveURL('https://example.org/there');
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  await expect(viewer.document.getByText('way out').locator('visible=true')).toBeVisible();
});

test('zooms the document with Ctrl and the wheel', async ({ viewer }) => {
  await viewer.open('sample.pdf');
  const level = viewer.el('zoom-level');
  const fit = (await level.textContent())!;
  await viewer.document.getByText('sample', { exact: false }).first().hover();
  await viewer.page.keyboard.down('Control');
  await viewer.page.mouse.wheel(0, -100);
  await viewer.page.keyboard.up('Control');
  await expect(level).not.toHaveText(fit);
});
