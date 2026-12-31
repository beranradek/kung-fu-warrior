import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: { target: 'es2023', chunkSizeWarningLimit: 6000 },
  // Some tests play a whole level: they need more than the default 5 s when the machine is busy.
  test: { include: ['src/**/*.test.ts', 'tools/**/*.test.ts'], environment: 'node', testTimeout: 60_000 },
});
