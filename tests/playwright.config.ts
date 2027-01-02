import { defineConfig } from '@playwright/test';

const PORT = 4330;

// Against the build, because `astro dev` does not serve the renderer.
export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${PORT}`,
    // The Chrome that is installed, so nothing has to be downloaded.
    channel: 'chrome',
  },
  webServer: {
    command: `npx astro preview --port ${PORT}`,
    cwd: '..',
    // Run by an agent, astro would leave the server behind in the background.
    env: { ASTRO_PREVIEW_BACKGROUND: '1' },
    port: PORT,
    reuseExistingServer: false,
  },
});
