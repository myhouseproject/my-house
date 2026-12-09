import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Publikacja pod GitHub Pages: https://myhouseproject.github.io/my-house/app/
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    // Syntax target = the browser floor the code already needs at runtime (structuredClone in commands/core.ts and the
    // store: Chrome/Edge 98, Firefox 94, Safari 15.4). Vite's default ('modules', Safari 14 / Chrome 87) made esbuild
    // down-level class fields and optional chaining for browsers that cannot run the app anyway (~5 KB gz of boot).
    target: ['chrome98', 'edge98', 'firefox94', 'safari15.4'],
    outDir: 'dist', sourcemap: true, manifest: true, chunkSizeWarningLimit: 1500,
    // shell-demo.html: the R0 shell on a fake in-memory runtime (synthetic data), for review without the real store
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), shellDemo: resolve(__dirname, 'shell-demo.html') } },
  },
  test: { environment: 'node', setupFiles: ['src/test-setup.ts'] },
});
