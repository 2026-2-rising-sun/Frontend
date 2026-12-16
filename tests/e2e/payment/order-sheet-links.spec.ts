import type { APIRequestContext, Page } from '@playwright/test'
import { expect, login, test } from '../shopping/fixture'
import { signUpBuyer } from '../support/buyer'
import { installAuthenticationDouble } from '../support/paymentAuthentication'

// 새 주문서 주문은 내 주문 목록에서 주문서 화면으로만 연결한다. 옛 결제 묶음·단건 주문 화면과 API는 없다.
const core = '/api/commercecore/v1'

async function buyer(request: APIRequestContext) {
  const { email, password } = await signUpBuyer(request)
  const login = await request.post('/api/member/v1/auth/login', { data: { email, password } })
  expect(login.ok()).toBe(true)
  return {
    email,
    password,
    headers: { Authorization: `Bearer ${(await login.json()).data.accessToken}` },
  }
}
/** 옛 결제 API(/payments)와 결제 묶음 조회(/payment-groups/{n}, /active) 요청, /api 404를 모은다. */
function watch(page: Page) {
  const legacy: string[] = []
  const notFound: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    const isLegacyPayment = path.startsWith('/api/') && /\/payments(\/|$)/.test(path)
    const isGroupLookup = /\/payment-groups\/[^/]+$/.test(path)
    if (isLegacyPayment || isGroupLookup) legacy.push(`${r.method()} ${path}`)
  })
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    const isApiNotFound = path.startsWith('/api/') && r.status() === 404
    if (isApiNotFound) notFound.push(`${r.request().method()} ${path}`)
  })
  return { legacy, notFound }
}
async function createSheet(page: Page, productId: string) {
  await page.goto(`/checkout?productId=${productId}&quantity=1`)
  await page.getByLabel('주문자 이름').fill('e2e 구매자')
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `${core}/order-sheets`,
  )
  await page.getByRole('button', { name: '결제하기', exact: true }).click()
  return (await (await created).json()).order.orderNumber as string
}

test('새 주문서로 만든 결제 전 주문은 내 주문 목록 카드에서 주문서로 연결한다', async ({
  page,
  request,
}) => {
  const productId = process.env.SHOPPING_E2E_PRODUCT_ID
  if (!productId) throw new Error('격리 환경의 SHOPPING_E2E_PRODUCT_ID 값을 지정하세요.')
  const member = await buyer(request)
  await login(page, member.email, member.password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  const sheet = await createSheet(page, productId)
  const sheetPath = `/order-sheets/${sheet}`
  const seen = watch(page)

  await page.goto('/orders/lookup')
  const detailLink = page.getByRole('link', { name: /주문 상세/ })
  const card = page.getByRole('listitem').filter({ has: detailLink })
  await expect(card).toHaveCount(1)
  await expect(card.getByRole('link', { name: /주문 상세/ })).toHaveAttribute('href', sheetPath)
  await expect(card.getByRole('link', { name: '이어서 결제', exact: true })).toHaveAttribute(
    'href',
    sheetPath,
  )
  await card.getByRole('link', { name: '이어서 결제', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet}$`))
  await expect(page.getByText('결제 인증을 진행해 주세요', { exact: true })).toBeVisible()
  await expect(page.getByText(/예전 결제 방식|예전 방식 주문/)).toHaveCount(0)
  await page.getByRole('button', { name: '주문 취소', exact: true }).click()
  await expect(page.getByText('주문이 취소되었어요', { exact: true })).toBeVisible()
  const server = await (
    await request.get(`${core}/order-sheets/${sheet}`, { headers: member.headers })
  ).json()
  expect(server.payment.orderStatus).toBe('CANCELLED')
  expect(seen.legacy).toEqual([])
  expect(seen.notFound).toEqual([])
})

test('결제가 끝난 새 주문서 주문의 주문 상세는 결제 묶음 조회 없이 주문서 화면으로 간다', async ({
  page,
  request,
}) => {
  const productId = process.env.SHOPPING_E2E_PRODUCT_ID
  if (!productId) throw new Error('격리 환경의 SHOPPING_E2E_PRODUCT_ID 값을 지정하세요.')
  const member = await buyer(request)
  await installAuthenticationDouble(page)
  await login(page, member.email, member.password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  const sheet = await createSheet(page, productId)
  await page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '주문이 완료되었어요', exact: true })).toBeVisible(
    { timeout: 30000 },
  )
  const seen = watch(page)

  await page.goto('/orders/lookup')
  await page.getByRole('link', { name: /주문 상세/ }).click()
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet}$`))
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  await expect(page.getByText(/찾을 수 없어요|불러오지 못했어요/)).toHaveCount(0)
  const server = await (
    await request.get(`${core}/order-sheets/${sheet}`, { headers: member.headers })
  ).json()
  expect(server.payment).toMatchObject({ orderStatus: 'PAID', paymentStatus: 'APPROVED' })
  expect(seen.legacy).toEqual([])
  expect(seen.notFound).toEqual([])
})
