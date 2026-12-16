import { defineConfig, devices } from '@playwright/test'
import { localLiveEnabled } from './scripts/runtime-mode'
import { e2eSelection } from './scripts/e2e-selection'
const prism = process.env.E2E_MODE === 'prism'
const features = process.env.E2E_MODE === 'features'
const payment = process.env.E2E_MODE === 'payment'
// 셸·.env.*.local의 위젯 공개키가 인증 대역을 대신하지 않도록 대역을 쓰는 모드는 키를 비운다.
const authDouble = {
  VITE_PG_AUTH_DOUBLE_URL: 'http://127.0.0.1:57040',
  VITE_TOSS_WIDGET_CLIENT_KEY: '',
}
const liveEnabled = localLiveEnabled()
const suite = prism
  ? 'prism'
  : features
    ? 'features'
    : process.env.E2E_MODE === 'integration'
      ? 'integration'
      : payment
        ? 'payment'
        : 'kind'
const baseURL =
  process.env.E2E_BASE_URL ?? (prism ? 'http://127.0.0.1:5274' : 'http://127.0.0.1:5174')
export default defineConfig({
  testDir: './tests/e2e',
  ...e2eSelection(process.env.E2E_MODE, liveEnabled),
  outputDir: './test-results/' + suite,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45000,
  expect: { timeout: 10000 },
  reporter: [['list'], ['json', { outputFile: `test-artifacts/${suite}-results.json` }]],
  use: {
    baseURL,
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ metadata: { liveEnabled } }],
  webServer:
    process.env.E2E_EXTERNAL_SERVER === 'true'
      ? undefined
      : {
          env: payment
            ? { VITE_LIVE_ENABLED: 'false', ...authDouble }
            : {
                VITE_LIVE_ENABLED: String(liveEnabled),
                ...(process.env.E2E_MODE === 'integration' ? authDouble : {}),
              },
          // 결제 모드는 호스트에서 띄운 Backend(127.0.0.1:8081~8085)에 Vite 기본 proxy로 붙는다. kind 포트 전달을 쓰지 않는다.
          command: payment
            ? 'npx vite --host 127.0.0.1 --port 5174 --strictPort'
            : 'node scripts/local-frontend.mjs' + (prism ? ' --prism' : ''),
          url: baseURL + '/api/member/v1/members/me',
          reuseExistingServer: false,
          timeout: 300000,
        },
})
