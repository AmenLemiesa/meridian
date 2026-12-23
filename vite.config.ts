import { defineConfig } from 'vitest/config';

// Published as a static multi-file page: every path is relative and the output stays readable.
export default defineConfig({
  base: './',
  build: {
    target: ['es2022', 'chrome110', 'safari16'],
    minify: false,
    sourcemap: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: { index: 'index.html' } },
  },
  worker: { format: 'iife' },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'], testTimeout: 60000 },
});
