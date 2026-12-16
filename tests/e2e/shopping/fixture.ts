import { test as base, expect, type Page } from '@playwright/test'

export { expect }
export const test = base.extend<{ monitorLive: void }>({
  monitorLive: [
    async ({ page, baseURL }, use) => {
      const connections: string[] = []
      page.on('request', (request) => {
        const url = new URL(request.url())
        if (
          /^\/api\/live(?:\/|$)/.test(url.pathname) ||
          /\.m3u8$/i.test(url.pathname) ||
          /(^|\.)live-video\.net$/.test(url.hostname) ||
          ['media', 'eventsource'].includes(request.resourceType())
        ) {
          connections.push(request.method() + ' ' + url.pathname)
        }
      })
      page.on('websocket', (socket) => {
        const url = new URL(socket.url())
        // Vite 개발 서버의 HMR 연결만 허용한다.
        if (
          url.host !== new URL(baseURL!).host ||
          url.pathname !== '/' ||
          !url.searchParams.has('token')
        ) {
          connections.push('WebSocket ' + url.pathname)
        }
      })
      await use()
      expect(connections, '방송 API·실시간 연결·미디어 요청').toEqual([])
    },
    { auto: true },
  ],
})

export async function login(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill(email)
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
}
