import { login } from '../shopping/fixture'
import { expect, test } from '../support/realServer'
import { signUpBuyer } from '../support/buyer'
import { buyNow, pay, SAMPLE } from '../support/orderSheet'
import { installAuthenticationDouble } from '../support/paymentAuthentication'

test('카드 거절이면 주문서가 결제 대기로 돌아오고 서버도 PENDING으로 남는다', async ({ page, request }) => {
  const { email, password } = await signUpBuyer(request)
  const core = '/api/commercecore/v1'
  let approvalCount = 0
  page.on('request', r => { if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/approval')) approvalCount++ })
  // 가짜 토스는 `pk-decline-*` 결제 키의 승인을 카드 거절로 응답한다.
  await installAuthenticationDouble(page, { paymentKeyPrefix: 'pk-decline' })
  await login(page, email, password)
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  const number = await buyNow(page)
  const approval = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `${core}/orders/${number}/approval`)
  await pay(page, SAMPLE.price + 3000)
  const result = await approval
  expect(result.ok()).toBe(true)
  expect((await result.json()).data).toMatchObject({ status: 'PENDING' })
  // 서버 주문은 결제 대기이고, 화면은 거절을 알리며 다시 결제할 수 있다.
  await expect(page.getByText('결제가 거절됐어요. 다시 결제해 주세요.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /원 결제하기$/ })).toBeVisible()
  const bearer = await (await request.post('/api/member/v1/auth/login', { data: { email, password } })).json()
  const server = async () => (await (await request.get(`${core}/orders/${number}`, { headers: { Authorization: `Bearer ${bearer.data.accessToken}` } })).json()).data
  expect(await server()).toMatchObject({ status: 'PENDING', paymentAmount: SAMPLE.price + 3000 })
  // 새로고침해도 결제 대기이고, 승인 요청은 한 번뿐이다.
  await page.reload()
  await expect(page.getByRole('button', { name: /원 결제하기$/ })).toBeVisible()
  expect((await server()).status).toBe('PENDING')
  expect(approvalCount).toBe(1)
})
