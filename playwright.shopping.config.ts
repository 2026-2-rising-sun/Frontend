import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:5389'
export default defineConfig({
  testDir: './tests/e2e/shopping',
  outputDir: './test-results/shopping',
  workers: 1,
  timeout: 60000,
  use: { baseURL },
  projects: [
    { name: '데스크톱', testMatch: 'navigation.spec.ts', use: devices['Desktop Chrome'] },
    {
      name: '모바일',
      testMatch: 'navigation.spec.ts',
      use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' },
    },
    { name: '실제 거래', testMatch: 'purchase.spec.ts', use: devices['Desktop Chrome'] },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5389 --strictPort',
    env: {
      VITE_LIVE_ENABLED: 'false',
      VITE_TOSS_WIDGET_CLIENT_KEY: '',
      VITE_PG_AUTH_DOUBLE_URL: 'http://127.0.0.1:57040',
    },
    url: baseURL,
    reuseExistingServer: false,
  },
})
