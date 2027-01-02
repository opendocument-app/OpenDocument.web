import { expect, test, type Page } from '@playwright/test';

/* The viewer has tests of its own; these are for how the site uses it. */

const opensText = (page: Page) => expect(page.locator('[data-viewer-zoom]').first()).toBeVisible({ timeout: 15_000 });

test('opens a sample in the demo of the homepage', async ({ page }) => {
  await page.goto('/');
  await page.locator('#demo [data-viewer-sample$=".odt"]').click();
  await opensText(page);
});

test('speaks the language of the page', async ({ page }) => {
  await page.goto('/de/tryit');
  await page.locator('[data-viewer-sample$=".odt"]').click();
  await opensText(page);
  await expect(page.locator('[data-viewer-pen]')).toHaveAttribute('aria-label', 'Dieses Dokument bearbeiten');
});

test('starts an empty document from a shortcut of the app', async ({ page }) => {
  await page.goto('/web?new=ods');
  await expect(page.locator('[data-active] [data-viewer-strip]')).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveTitle(/^Untitled\.ods/);
  expect(new URL(page.url()).search).toBe('');
});

test('opens a document without a network', async ({ page, context }) => {
  await page.goto('/web');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.goto('/web?new=odt');
  await expect(page.locator('[data-active] [data-viewer-strip]')).toBeVisible({ timeout: 15_000 });
});

test.describe('in German', () => {
  test.use({ locale: 'de-DE' });
  test('the app speaks the language of the browser', async ({ page }) => {
    await page.goto('/web');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.locator('[data-viewer-pick]').first()).toHaveText(/öffnen/i);
    await expect(page.locator('[data-web-home]')).toHaveAttribute('href', '/de');
  });
});
