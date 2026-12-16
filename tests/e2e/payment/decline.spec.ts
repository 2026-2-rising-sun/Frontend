import { expect, login, test } from '../shopping/fixture'
import { signUpBuyer } from '../support/buyer'
import { installAuthenticationDouble } from '../support/paymentAuthentication'

test('카드 거절이면 주문서가 결제 대기로 돌아오고 서버도 PENDING·DECLINED로 남는다', async ({
  page,
  request,
}) => {
  const productId = process.env.SHOPPING_E2E_PRODUCT_ID
  if (!productId) throw new Error('격리 환경의 SHOPPING_E2E_PRODUCT_ID 값을 지정하세요.')
  const { email, password } = await signUpBuyer(request)
  const core = '/api/commercecore/v1'
  const response = (method: string, path: string) =>
    page.waitForResponse(
      (r) => r.request().method() === method && new URL(r.url()).pathname === path,
    )
  let approvalCount = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/payment/approval'))
      approvalCount++
  })
  // 가짜 토스는 `pk-decline-*` 결제 키의 승인을 카드 거절로 응답한다.
  await installAuthenticationDouble(page, { paymentKeyPrefix: 'pk-decline' })

  await login(page, email, password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto(`/checkout?productId=${productId}&quantity=1`)
  await page.getByLabel('주문자 이름').fill('e2e 구매자')
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const created = response('POST', core + '/order-sheets')
  await page.getByRole('button', { name: '결제하기' }).click()
  const createdResult = await created
  expect(createdResult.status()).toBe(201)
  const sheet = core + '/order-sheets/' + (await createdResult.json()).order.orderNumber

  const approval = response('POST', sheet + '/payment/approval')
  // 화면이 승인 뒤 다시 읽는 주문서 조회 응답을 관찰한다(가로채지 않는다).
  const declined = page.waitForResponse(
    async (r) =>
      r.request().method() === 'GET' &&
      new URL(r.url()).pathname === sheet &&
      (await r.json()).payment?.paymentStatus === 'DECLINED',
  )
  await page.getByRole('button', { name: '결제 인증하기' }).click()
  const approvalResult = await approval
  expect(approvalResult.ok()).toBe(true)
  expect(await approvalResult.json()).toMatchObject({
    orderStatus: 'PENDING',
    paymentStatus: 'DECLINED',
  })
  expect((await (await declined).json()).payment).toMatchObject({
    orderStatus: 'PENDING',
    paymentStatus: 'DECLINED',
  })
  await expect(page.getByText('결제 인증을 진행해 주세요', { exact: true })).toBeVisible()
  // 문구만으로는 승인 전 PENDING과 구분되지 않으므로 새로고침 뒤 서버 상태를 다시 확인한다.
  const reloaded = response('GET', sheet)
  await page.reload()
  expect((await (await reloaded).json()).payment).toMatchObject({
    orderStatus: 'PENDING',
    paymentStatus: 'DECLINED',
  })
  await expect(page.getByText('결제 인증을 진행해 주세요', { exact: true })).toBeVisible()
  expect(approvalCount).toBe(1)
})
