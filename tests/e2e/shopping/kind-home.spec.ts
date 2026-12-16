import { expect, test } from './fixture'

test('기본 kind 환경에서 회원 로그인과 홈의 Catalog 목록을 조회한다', async ({ page }) => {
  const products = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/catalog/v1/products',
  )
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /기준 판매 인기/ })).toBeVisible()
  const response = await products
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({ success: true, data: { items: expect.any(Array) } })
  await expect(page.locator('a[href^="/lives"]')).toHaveCount(0)
  await page.getByRole('link', { name: '로그인', exact: true }).click()
  await page.getByLabel('아이디 또는 이메일').fill('user@local.test')
  await page.getByLabel('비밀번호', { exact: true }).fill('user')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
})
