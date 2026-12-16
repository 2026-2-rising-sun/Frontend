import { test, expect, login } from './fixture'

test('홈과 판매자 메뉴, 보관한 알림에서 방송 연결이 시작되지 않는다', async ({ page }) => {
  const date = '2026-10-16T00:00:00Z'
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname
      const ok = (data: unknown) => route.fulfill({ json: { success: true, data } })
      const items = (values: unknown[]) => ok({ items: values, hasNext: false, nextCursor: null })
      if (path.includes('/auth/'))
        return ok({ accessToken: 'test-access', refreshToken: 'test-refresh' })
      if (path.endsWith('/members/me'))
        return ok({
          memberId: '00000000-0000-0000-0000-000000000001',
          email: 'seller@test.dev',
          displayName: '판매자',
          roles: ['SELLER'],
        })
      if (path.endsWith('/unread-count')) return ok({ unreadCount: 1 })
      if (path.endsWith('/notifications'))
        return items([
          {
            id: 7,
            eventType: 'BroadcastStarted',
            title: '보관한 방송 소식',
            body: '방송이 시작됐어요.',
            linkType: 'BROADCAST',
            linkValue: '42',
            occurredAt: date,
            readAt: null,
          },
        ])
      if (path.endsWith('/broadcast-alerts')) return items([{ targetId: 42, createdAt: date }])
      if (path.endsWith('/broadcast-alerts/42') && route.request().method() === 'DELETE')
        return route.fulfill({ status: 204 })
      if (path.endsWith('/restock-alerts') || path.endsWith('/products')) return items([])
      return route.fulfill({ status: 404 })
    },
  )
  await page.clock.install()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /기준 판매 인기/ })).toBeVisible()
  await expect(page.getByText('순위에 올릴 상품이 아직 없어요.')).toBeVisible()
  await expect(page.locator('a[href^="/lives"]')).toHaveCount(0)
  await page.clock.runFor(16000)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await login(page, 'seller@test.dev', 'password')
  await expect(page.getByRole('heading', { name: '상품 관리', exact: true })).toBeVisible()
  await expect(page.locator('a[href^="/seller/lives"]')).toHaveCount(0)
  await page.goto('/notifications')
  const notification = page.getByRole('listitem').filter({ hasText: '보관한 방송 소식' })
  await expect(notification).toContainText('방송이 시작됐어요.')
  await expect(notification.getByRole('link')).toHaveCount(0)
  await page.getByRole('link', { name: '내 알림 신청 관리' }).click()
  const record = page.getByRole('listitem').filter({ hasText: '방송 #42' })
  await expect(record).toBeVisible()
  await expect(record.getByRole('link')).toHaveCount(0)
  await record.getByRole('button', { name: '알림 해제' }).click()
  await expect(record).toHaveCount(0)
  for (const path of [
    '/lives',
    '/lives/42',
    '/seller/lives',
    '/seller/lives/new',
    '/seller/lives/42',
  ]) {
    await page.goto(path)
    await expect(page.getByText('페이지를 찾을 수 없어요')).toBeVisible()
  }
})
