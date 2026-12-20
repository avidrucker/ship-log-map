// Vitest config used for mutation testing (Stryker). `pnpm test` still runs Jest.
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: { '@jest/globals': fileURLToPath(new URL('./test-support/jest-globals-shim.js', import.meta.url)) },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.js', 'src/**/*.test.jsx'],
    exclude: ['src/**/*.bench.test.js', 'node_modules/**', 'e2e/**'],
    setupFiles: ['./test-support/vitest-setup.js'],
  },
});
