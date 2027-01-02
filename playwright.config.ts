import { defineConfig } from '@playwright/test';

const PORT = 4329;

// Against the try-out pages, as they are built.
export default defineConfig({
  testDir: 'viewer/tests/browser',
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
    command: `npm run try -- --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: false,
  },
});
