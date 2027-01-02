import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [tailwindcss()],
  build: {
    target: 'es2022',
    rolldownOptions: { input: ['index.html', 'tabs.html'].map((page) => `${import.meta.dirname}/${page}`) },
  },
});
