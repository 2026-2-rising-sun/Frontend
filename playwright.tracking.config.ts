import { defineConfig, devices } from '@playwright/test'
// 행동 기록은 기본으로 꺼져 있다. 이 설정만 켜고 기록 요청이 나가는지 본다. 홈 메인 배너에 방송 슬라이드가 섞이는 배포 모습대로 Live 도 켠다.
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/tracking-ui.spec.ts',
  workers: 1,
  timeout: 30000,
  outputDir: './test-results/tracking-ui',
  use: {
    baseURL: 'http://127.0.0.1:5392',
    ...devices['Desktop Chrome'],
    screenshot: 'only-on-failure',
  },
  webServer: {
    env: { VITE_TRACKING_ENABLED: 'true', VITE_LIVE_ENABLED: 'true' },
    command: 'npm run dev -- --host 127.0.0.1 --port 5392',
    url: 'http://127.0.0.1:5392',
    reuseExistingServer: false,
  },
})
