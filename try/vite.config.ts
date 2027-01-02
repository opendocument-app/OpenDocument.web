import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  // The samples, and the renderer that `scripts/sync-odr.mjs` copies there.
  publicDir: '../public',
  plugins: [tailwindcss()],
  build: {
    target: 'es2022',
    rolldownOptions: { input: ['index.html', 'tabs.html'].map((page) => `${import.meta.dirname}/${page}`) },
  },
});
