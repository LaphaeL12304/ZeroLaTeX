// Browser tests (e2e/*.e2e.ts): `npm run e2e`. They start their own dev server on a port of their own, so a
// server you already run is left alone. Firefox and Chromium both run; `npm run e2e -- --project=firefox` for one.
import { defineConfig, devices } from '@playwright/test';

const PORT = 5190;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts', // not *.test.ts, which vitest takes
  fullyParallel: true,
  reporter: [['list']],
  // The page picks its language from the browser: Chinese, as most users have it.
  use: { baseURL: `http://localhost:${PORT}`, locale: 'zh-CN', trace: 'retain-on-failure' },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
  },
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
