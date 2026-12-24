import { defineConfig } from '@playwright/test';
import { origin, port } from './tests/e2e/origin';
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'artifacts/test-reports/' + (process.env.QA_SUITE ?? 'browser') + '/test-results',
  timeout: 45000,
  expect: { timeout: 8000 },
  fullyParallel: true,
  workers: 2,
  retries: 0,
  reporter: [
    ['list'],
    [
      'json',
      {
        outputFile:
          'artifacts/test-reports/' + (process.env.QA_SUITE ?? 'browser') + '/results.json',
      },
    ],
    [
      'html',
      {
        outputFolder: 'artifacts/test-reports/' + (process.env.QA_SUITE ?? 'browser') + '/html',
        open: 'never',
      },
    ],
  ],
  use: {
    baseURL: origin,
    viewport: { width: 393, height: 852 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    {
      name: 'firefox',
      testMatch: ['**/compat.spec.ts', '**/modal-scroll.spec.ts'],
      use: { browserName: 'firefox' },
    },
    {
      name: 'webkit',
      testMatch: ['**/compat.spec.ts', '**/modal-scroll.spec.ts'],
      use: { browserName: 'webkit' },
    },
  ],
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: origin,
    reuseExistingServer: false,
    timeout: 30000,
  },
});
