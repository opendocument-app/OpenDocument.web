import { defineConfig } from '@playwright/test';

const PORT = 4329;

// Against the build, because `astro dev` does not serve the renderer.
export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 6,
  timeout: 25_000,
  expect: { timeout: 6_000 },
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${PORT}`,
    // The Chrome that is installed, so nothing has to be downloaded.
    channel: 'chrome',
    actionTimeout: 6_000,
    trace: 'on-first-retry',
  },
  webServer: {
    command: `npx astro preview --port ${PORT}`,
    // Run by an agent, astro would leave the server behind in the background.
    env: { ASTRO_PREVIEW_BACKGROUND: '1' },
    port: PORT,
    reuseExistingServer: false,
  },
});
