import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Publikacja pod GitHub Pages: https://myhouseproject.github.io/my-house/app/
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 1500 },
  test: { environment: 'node' },
});
