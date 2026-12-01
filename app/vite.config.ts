import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Publikacja pod GitHub Pages: https://myhouseproject.github.io/my-house/app/
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist', sourcemap: true, manifest: true, chunkSizeWarningLimit: 1500,
    // shell-demo.html: the R0 shell on a fake in-memory runtime (synthetic data), for review without the real store
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), shellDemo: resolve(__dirname, 'shell-demo.html') } },
  },
  test: { environment: 'node' },
});
