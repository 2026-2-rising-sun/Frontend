import { defineConfig, devices } from '@playwright/test'
import { localLiveEnabled } from './scripts/runtime-mode'
import { e2eSelection } from './scripts/e2e-selection'
const prism = process.env.E2E_MODE === 'prism'
const features = process.env.E2E_MODE === 'features'
const liveEnabled = localLiveEnabled()
const suite = prism ? 'prism' : features ? 'features' : process.env.E2E_MODE === 'integration' ? 'integration' : 'kind'
const baseURL = process.env.E2E_BASE_URL ?? (prism ? 'http://127.0.0.1:5274' : 'http://127.0.0.1:5174')
export default defineConfig({
  testDir: './tests/e2e', ...e2eSelection(process.env.E2E_MODE, liveEnabled),
  outputDir: './test-results/' + suite,
  fullyParallel: false, workers: 1, retries: 0, timeout: 45000,
  expect: { timeout: 10000 }, reporter: [['list'], ['json', { outputFile: `test-artifacts/${suite}-results.json` }]],
  use: { baseURL, ...devices['Desktop Chrome'], trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ metadata: { liveEnabled } }],
  webServer: process.env.E2E_EXTERNAL_SERVER === 'true' ? undefined : { env: { VITE_LIVE_ENABLED: String(liveEnabled), ...(process.env.E2E_MODE === 'integration' ? { VITE_PG_AUTH_DOUBLE_URL: 'http://127.0.0.1:57040' } : {}) }, command: 'node scripts/local-frontend.mjs' + (prism ? ' --prism' : ''), url: baseURL + '/api/member/v1/members/me', reuseExistingServer: false, timeout: 300000 },
})
