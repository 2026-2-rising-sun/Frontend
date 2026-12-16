import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/video-status-ui.spec.ts',
  workers: 1,
  timeout: 30000,
  outputDir: './test-results/video-status-ui',
  use: {
    baseURL: 'http://127.0.0.1:5388',
    ...devices['Desktop Chrome'],
    screenshot: 'only-on-failure',
  },
  webServer: {
    env: { VITE_LIVE_ENABLED: 'true' },
    command: 'npm run dev -- --host 127.0.0.1 --port 5388',
    url: 'http://127.0.0.1:5388',
    reuseExistingServer: !process.env.CI,
  },
})
