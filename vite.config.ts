import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**'],
      reporter: ['text', 'json', 'html'],
      reportsDirectory: 'artifacts/test-reports/unit/coverage',
    },
    reporters: ['default', 'json'],
    outputFile: 'artifacts/test-reports/vitest-latest.json',
  },
});
