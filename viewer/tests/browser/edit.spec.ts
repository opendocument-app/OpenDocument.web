import { readFile } from 'node:fs/promises';
import { bytesOf, expect, loadEngine, test, textOf } from './viewer';

test('edits a text, takes it back, and saves it', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await expect(viewer.el('save')).toBeHidden();
  await viewer.el('pen').click();
  await expect(viewer.el('save')).toBeDisabled();
  await viewer.typeAt('A sample document', 'X');
  await expect(viewer.document.getByText('A sample document')).toHaveCount(0);
  await expect(viewer.el('save')).toBeEnabled();

  await viewer.el('undo').locator('visible=true').click();
  await expect(viewer.document.getByText('A sample document')).not.toHaveCount(0);
  await viewer.typeAt('What you are looking at', 'Quagga');

  const saved = await viewer.save();
  expect(await textOf(saved, 'sample.odt')).toContain('Quagga');
  await expect(viewer.el('save')).toBeDisabled();

  // The page goes on, and a second save has both changes.
  await viewer.typeAt('A sample document', 'Okapi');
  const again = await textOf(await viewer.save(), 'sample.odt');
  expect(again).toContain('Quagga');
  expect(again).toContain('Okapi');
});

for (const { name, at } of [
  { name: 'sample.docx', at: 'What you are looking at' },
  { name: 'sample.pptx', at: 'A sample presentation' },
]) {
  test(`saves a changed ${name}`, async ({ viewer }) => {
    await viewer.open(name);
    await viewer.el('pen').click();
    await viewer.typeAt(at, 'Zebra');
    expect(await textOf(await viewer.save(), name)).toContain('Zebra');
    await expect(viewer.el('save')).toBeDisabled();
  });
}

for (const name of ['sample.ods', 'sample.xlsx']) {
  test(`saves a changed cell of ${name} with what depends on it`, async ({ viewer }) => {
    await viewer.open(name);
    await viewer.el('pen').click();
    const row = viewer.document.locator('tr').filter({ hasText: 'Canoe rental' });
    await row.locator('td').filter({ hasText: /^3$/ }).click();
    await viewer.page.keyboard.type('5');
    await viewer.page.keyboard.press('Enter');
    await expect(row).toContainText('75.00');
    expect(await textOf(await viewer.save(), name)).toMatch(/Canoe rental\t5\t15\.00\t75\.00/);
    await expect(viewer.el('save')).toBeDisabled();
  });
}

test('asks before changes are dropped', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  await viewer.typeAt('A sample document', 'Zebra');
  await expect(viewer.el('save')).toBeEnabled();
  await viewer.el('reset').click();
  await viewer.answer('Cancel');
  await expect(viewer.el('alert')).toBeHidden();
  await expect(viewer.el('filename')).toHaveText('sample.odt');
  // Asking twice gives nothing up.
  await viewer.el('reset').click();
  await viewer.el('reset').click();
  await viewer.answer('Discard');
  await expect(viewer.el('actions')).toBeVisible();
  await expect(viewer.el('pen')).toBeHidden();

  // Without a change there is nothing to ask about.
  await viewer.open('sample.odt');
  await viewer.el('reset').click();
  await expect(viewer.el('actions')).toBeVisible();
});

test('saves the changes, and then closes', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  await viewer.typeAt('A sample document', 'Zebra');
  await expect(viewer.el('save')).toBeEnabled();
  await viewer.el('reset').click();
  const [download] = await Promise.all([viewer.page.waitForEvent('download'), viewer.answer('Save')]);
  expect(await textOf(await bytesOf(download), 'sample.odt')).toContain('Zebra');
  await expect(viewer.el('actions')).toBeVisible();
});

test('takes a question that another message replaced as a no', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  await viewer.typeAt('A sample document', 'Zebra');
  await expect(viewer.el('save')).toBeEnabled();
  await viewer.el('reset').click();
  await expect(viewer.el('alert')).toContainText('never saved');
  await viewer.el('pen').click();
  await expect(viewer.el('alert')).toBeHidden();
  await viewer.el('reset').click();
  await expect(viewer.el('alert')).toContainText('never saved');
  await expect(viewer.el('filename')).toHaveText('sample.odt');
});

test('formats the selection and shows what it has', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  await viewer.document.getByText('What you are looking at').first().dblclick();
  const underline = viewer.el('style', 'underline');
  await expect(underline).toHaveAttribute('aria-pressed', 'false');
  await underline.click();
  await expect(underline).toHaveAttribute('aria-pressed', 'true');
  await viewer.el('font').selectOption('Georgia');
  await expect(viewer.el('font')).toHaveValue('Georgia');

  await viewer.openPopup(viewer.el('palette-open', 'color'));
  await viewer.el('palette').getByRole('button', { name: 'Red', exact: true }).click();
  await expect(viewer.el('palette')).toBeHidden();
  await viewer.openPopup(viewer.el('palette-open', 'color'));
  await expect(viewer.el('palette').locator('[data-palette-section="recent"]')).toBeVisible();
  await viewer.page.keyboard.press('Escape');
  await expect(viewer.el('palette')).toBeHidden();
});

test('inserts a table and a comment at the caret', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  await viewer.document.getByText('What you are looking at').first().click();
  const tables = await viewer.document.locator('table').count();
  await viewer.el('insert', 'table').click();
  await expect(viewer.document.locator('table')).not.toHaveCount(tables);

  await viewer.document.getByText('A sample document').first().click();
  await viewer.el('insert', 'comment').click();
  await viewer.el('comment-author').fill('Ada');
  await viewer.el('comment-text').fill('A remark');
  await viewer.el('comment-text').press('Enter');
  await expect(viewer.el('comment')).toBeHidden();
  await expect(viewer.document.getByText('A remark')).not.toHaveCount(0);
});

test('inserts a picture', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  await viewer.document.getByText('What you are looking at').first().click();
  const before = await viewer.document.locator('img').count();
  const chosen = viewer.page.waitForEvent('filechooser');
  await viewer.el('insert', 'picture').click();
  await (await chosen).setFiles('viewer/tests/fixtures/picture.png');
  await expect(viewer.document.locator('img')).not.toHaveCount(before);
});

test('inserts a PNG that is named as a JPEG', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  await viewer.document.getByText('What you are looking at').first().click();
  const before = await viewer.document.locator('img').count();
  const chosen = viewer.page.waitForEvent('filechooser');
  await viewer.el('insert', 'picture').click();
  const buffer = await readFile('viewer/tests/fixtures/picture.png');
  await (await chosen).setFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer });
  await expect(viewer.document.locator('img')).not.toHaveCount(before);
});

test('adds, moves and deletes a sheet', async ({ viewer }) => {
  await viewer.open('sample.ods');
  await viewer.el('pen').click();
  const tabs = viewer.el('sheet-list').getByRole('tab');
  // A workbook of one sheet shows its tab with the pen down.
  await expect(tabs).not.toHaveCount(0);
  const before = await tabs.count();
  await viewer.el('sheet-new').click();
  await expect(tabs).toHaveCount(before + 1);
  const added = await tabs.nth(before).textContent();
  await tabs.nth(before).click();
  await expect(tabs.nth(before)).toHaveAttribute('aria-selected', 'true');
  await viewer.openPopup(viewer.el('sheet-more'));
  await viewer.el('sheet-move', '-1').click();
  await expect(tabs.nth(before - 1)).toHaveText(added!);
  await viewer.openPopup(viewer.el('sheet-more'));
  await viewer.el('sheet-delete').click();
  await expect(tabs).toHaveCount(before);
});

test('adds a slide in the overview', async ({ viewer }) => {
  await viewer.open('sample.odp');
  await viewer.el('pen').click();
  await viewer.el('overview-open').locator('visible=true').first().click();
  const parts = viewer.el('overview-list').locator('li');
  await expect(parts).not.toHaveCount(0);
  const before = await parts.count();
  await expect(parts.first().locator('iframe')).toHaveCount(1);
  await viewer.openPopup(parts.first().locator('[aria-haspopup=menu]'));
  await viewer.el('part', 'new').click();
  await expect(parts).toHaveCount(before + 1);
});

test('marks a pdf, changes its pages, and saves both', async ({ viewer }) => {
  await viewer.open('sample.pdf');
  await viewer.el('pen').click();
  await viewer.document.getByText('sample', { exact: false }).first().dblclick();
  await viewer.el('tool', 'highlight').click();
  await expect(viewer.el('save')).toBeEnabled();

  await viewer.el('overview-open').locator('visible=true').first().click();
  const parts = viewer.el('overview-list').locator('li');
  await expect(parts).not.toHaveCount(0);
  const before = await parts.count();
  await viewer.openPopup(parts.first().locator('[aria-haspopup=menu]'));
  await viewer.el('part', 'new').click();
  await expect(parts).toHaveCount(before + 1);

  const doc = (await loadEngine()).open(await viewer.save(), { name: 'sample.pdf' });
  const pages = doc.pdfDocument().pages();
  expect(pages).toHaveLength(before + 1);
  expect(pages.flatMap((p) => p.annotations()).map((a) => a.subtype())).toContain('Highlight');
  doc.close();
  await expect(viewer.el('save')).toBeDisabled();
});

test('keeps a drawn signature and arms it', async ({ viewer }) => {
  await viewer.open('sample.pdf');
  await viewer.el('pen').click();
  await viewer.el('tool', 'stamp').click();
  await expect(viewer.el('sign')).toBeVisible();
  await expect(viewer.el('sign-done')).toBeDisabled();
  const pad = (await viewer.el('sign-pad').boundingBox())!;
  await viewer.page.mouse.move(pad.x + 30, pad.y + 60);
  await viewer.page.mouse.down();
  await viewer.page.mouse.move(pad.x + 120, pad.y + 90, { steps: 4 });
  await viewer.page.mouse.up();
  await viewer.el('sign-keep').check();
  await viewer.el('sign-done').click();
  await expect(viewer.el('sign-toast')).toBeVisible();
  expect(await viewer.page.evaluate(() => localStorage.getItem('odr-signature'))).toMatch(/^\[\[/);
  await viewer.el('tool', 'stamp').click();
  await expect(viewer.el('sign-toast')).toBeHidden();
});

test('starts an empty document in the edit mode', async ({ viewer }) => {
  await viewer.el('blank', 'odt').click();
  await viewer.ready('Untitled.odt');
  await expect(viewer.el('strip')).toBeVisible();
});

test('restores changes that were never saved', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  await viewer.typeAt('A sample document', 'Zebra');
  await expect(viewer.el('save')).toBeEnabled();
  await expect.poll(viewer.checkpoints, { timeout: 15_000 }).toBe(1);

  await viewer.page.reload();
  await viewer.el('kept').getByRole('button', { name: 'Restore' }).click();
  await viewer.ready('sample.odt');
  await expect(viewer.document.getByText('Zebra')).not.toHaveCount(0);
  await expect(viewer.el('save')).toBeEnabled();
  expect(await textOf(await viewer.save(), 'sample.odt')).toContain('Zebra');
  await expect.poll(viewer.checkpoints).toBe(0);
});

test('saves a cell that is still open', async ({ viewer }) => {
  await viewer.open('sample.csv');
  await viewer.el('pen').click();
  await viewer.document.locator('td').filter({ hasText: /\w/ }).nth(1).dblclick();
  await viewer.page.keyboard.type('Zebra');
  // The disc waits for a change that counts; the first one closes the cell.
  await viewer.page.keyboard.press('Enter');
  await expect(viewer.el('save')).toBeEnabled();
  await viewer.document.locator('td').filter({ hasText: /\w/ }).nth(2).dblclick();
  await viewer.page.keyboard.type('Quagga');
  const saved = new TextDecoder().decode(await viewer.save());
  expect(saved).toContain('Zebra');
  expect(saved).toContain('Quagga');
});

test('says why a save leaves out a formula that is still open', async ({ viewer }) => {
  await viewer.open('sample.csv');
  await viewer.el('pen').click();
  const cells = viewer.document.locator('td').filter({ hasText: /\w/ });
  await cells.nth(1).dblclick();
  await viewer.page.keyboard.type('Zebra');
  await viewer.page.keyboard.press('Enter');
  await expect(viewer.el('save')).toBeEnabled();
  await cells.nth(2).dblclick();
  await viewer.page.keyboard.type('=SUM(A1');
  await viewer.save();
  await expect(viewer.el('alert')).toContainText('formula');
});

test('asks before a cell that is still open is dropped', async ({ viewer }) => {
  await viewer.open('sample.csv');
  await viewer.el('pen').click();
  await viewer.document.locator('td').filter({ hasText: /\w/ }).nth(1).dblclick();
  await viewer.page.keyboard.type('Zebra');
  await viewer.el('reset').click();
  await viewer.answer('Discard');
  await expect(viewer.el('actions')).toBeVisible();
});

test('draws on a text with the pen', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  const pen = viewer.el('draw', 'pen');
  await pen.click();
  await expect(pen).toHaveAttribute('aria-pressed', 'true');
  const at = (await viewer.document.getByText('What you are looking at').first().boundingBox())!;
  const lines = await viewer.document.locator('svg path').count();
  await viewer.page.mouse.move(at.x + 20, at.y + 5);
  await viewer.page.mouse.down();
  await viewer.page.mouse.move(at.x + 120, at.y + 25, { steps: 5 });
  await viewer.page.mouse.up();
  await expect(viewer.document.locator('svg path')).not.toHaveCount(lines);
  await expect(viewer.el('save')).toBeEnabled();
  await pen.click();
  await expect(pen).toHaveAttribute('aria-pressed', 'false');

  // The edit mode takes the pen along.
  await pen.click();
  await expect(pen).toHaveAttribute('aria-pressed', 'true');
  await viewer.el('pen').click();
  await viewer.el('pen').click();
  await expect(pen).toHaveAttribute('aria-pressed', 'false');
});

test('adds a row to the table of a text', async ({ viewer }) => {
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  const cell = viewer.document.locator('td').first();
  await cell.click();
  const rows = await viewer.document.locator('tr').count();
  await viewer.page.locator('[data-viewer-structure-call=insertRows][data-viewer-structure-where=below]').click();
  await expect(viewer.document.locator('tr')).not.toHaveCount(rows);
  await viewer.document.getByText('A sample document').first().click();
  await expect(viewer.el('structure')).toBeHidden();
});

test('closes the groups of the strip on a phone', async ({ viewer }) => {
  await viewer.page.setViewportSize({ width: 390, height: 800 });
  await viewer.open('sample.odt');
  await viewer.el('pen').click();
  await viewer.el('group', 'text').click();
  await expect(viewer.el('font')).toBeVisible();
  await viewer.el('back').click();
  await expect(viewer.el('font')).toBeHidden();
  await expect(viewer.el('group', 'text')).toBeVisible();
});

test('moves a slide by a drag in the overview', async ({ viewer }) => {
  await viewer.open('sample.odp');
  await viewer.el('pen').click();
  await viewer.el('overview-open').locator('visible=true').first().click();
  const parts = viewer.el('overview-list').locator('li');
  await expect(parts.nth(1)).toBeVisible();
  await parts.first().locator('button').first().click();
  await expect(parts.first().locator('[aria-current=true]')).toHaveCount(1);
  const from = (await parts.first().boundingBox())!;
  const to = (await parts.nth(1).boundingBox())!;
  const { mouse } = viewer.page;
  await mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await mouse.down();
  await mouse.move(to.x + to.width / 2, to.y + to.height - 4, { steps: 5 });
  await mouse.up();
  await expect(viewer.el('save')).toBeEnabled();
  const text = await textOf(await viewer.save(), 'sample.odp');
  expect(text).toMatch(/Slide by slide.*A sample presentation.*Now try your own/s);
});

test('counts the formulas that an edit on another sheet reaches, and saves them anew', async ({ viewer }) => {
  await viewer.open('sample.ods');
  await viewer.el('pen').click();
  const tabs = viewer.el('sheet-list').getByRole('tab');
  const name = (await tabs.first().textContent())!;
  const cell = viewer.document.locator('tr').filter({ hasText: 'Canoe rental' }).locator('td').filter({ hasText: /^3$/ });
  const at = await cell.evaluate((td) => {
    const row = td.parentElement!;
    const rows = [...row.parentElement!.children].filter((r) => r.querySelector('td'));
    const cells = [...row.children].filter((c) => c.localName === 'td');
    return String.fromCharCode(65 + cells.indexOf(td)) + (rows.indexOf(row) + 1);
  });
  await viewer.el('sheet-new').click();
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  const box = (await viewer.root.locator('[data-viewer-frame-host] iframe').boundingBox())!;
  await viewer.page.mouse.click(box.x + 110, box.y + 70);
  await viewer.page.keyboard.type(`=${name}!${at}*1000+7`);
  await viewer.page.keyboard.press('Enter');
  await viewer.save();
  await expect(viewer.document.getByText('3007', { exact: true })).not.toHaveCount(0);

  await expect(viewer.el('pen')).toHaveAttribute('aria-pressed', 'true');
  await tabs.first().click();
  await cell.click();
  await viewer.page.keyboard.type('5');
  await viewer.page.keyboard.press('Enter');
  await expect(viewer.el('stale')).toContainText('1');
  await viewer.save();
  await expect(viewer.el('stale')).toBeHidden();
  await expect(viewer.document.getByText('5007', { exact: true })).not.toHaveCount(0);
});

test('keeps saying what a save could not compute', async ({ viewer }) => {
  await viewer.open('sample.ods');
  await viewer.el('pen').click();
  await viewer.el('sheet-new').click();
  await expect(viewer.el('sheet-list').getByRole('tab').last()).toHaveAttribute('aria-selected', 'true');
  const box = (await viewer.root.locator('[data-viewer-frame-host] iframe').boundingBox())!;
  const typeIn = async (y: number, text: string) => {
    await viewer.page.mouse.click(box.x + 110, box.y + y);
    await viewer.page.keyboard.type(text);
    await viewer.page.keyboard.press('Enter');
  };
  await typeIn(70, '=A1+B1+A2+B2+A3+B3+A4+B4');
  await viewer.save();
  const note = viewer.el('stale');
  await expect(note).toContainText('could not be computed here');
  await expect(viewer.el('pen')).toHaveAttribute('aria-pressed', 'true');
  await expect(viewer.el('sheet-list').getByRole('tab').last()).toHaveAttribute('aria-selected', 'true');
  // The new page can still be on its way to the sheet.
  await expect(async () => {
    await typeIn(130, 'Zebra');
    await expect(viewer.el('save')).toBeEnabled({ timeout: 1000 });
  }).toPass();
  await expect(note).toContainText('could not be computed here');
});
