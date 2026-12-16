import { waitForCatalogProduct } from '../support/catalog'
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import { randomUUID } from 'node:crypto'
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1cAAAAASUVORK5CYII=',
  'base64',
)
async function login(page: Page, name = 'user', password = name) {
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill(name)
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: name === 'seller' ? '상품 관리' : '내 계정', exact: true }),
  ).toBeVisible()
}
async function bearer(request: APIRequestContext, account = 'seller') {
  const response = await request.post('/api/member/v1/auth/login', {
    data: { email: account + '@local.test', password: account },
  })
  expect(response.ok()).toBeTruthy()
  return { Authorization: 'Bearer ' + (await response.json()).data.accessToken }
}
async function fixture(request: APIRequestContext) {
  const headers = await bearer(request)
  const image = await request.post('/api/commercecore/v1/seller/product-images', {
    headers,
    multipart: { file: { name: 'fixture.png', mimeType: 'image/png', buffer: png } },
  })
  expect(image.ok()).toBeTruthy()
  const name = 'E2E 상품 ' + randomUUID().slice(0, 8)
  const created = await request.post('/api/commercecore/v1/seller/products', {
    headers: { ...headers, 'X-Idempotency-Key': randomUUID() },
    data: {
      name,
      description: '실제 kind API 테스트 상품',
      mainImageId: (await image.json()).data.imageId,
    },
  })
  expect(created.ok()).toBeTruthy()
  const productId = String((await created.json()).data.productId)
  const sale = await request.post('/api/commercecore/v1/sales', {
    headers,
    data: { productId: Number(productId), price: 10000, initialStock: 20 },
  })
  expect(sale.ok()).toBeTruthy()
  const salesId = (await sale.json()).id
  expect(
    (
      await request.patch(`/api/commercecore/v1/sales/${salesId}/status`, {
        headers,
        data: { status: 'ON_SALE' },
      })
    ).ok(),
  ).toBeTruthy()
  await waitForCatalogProduct(request, productId)
  return { productId, name, headers, salesId }
}
test(
  '방송: 상품 연결·순서·해제와 SSE 채팅·좋아요·방송 종료를 확인한다',
  { tag: '@live' },
  async ({ page, request, browser }) => {
    const f = await fixture(request)
    const f2 = await fixture(request)
    const title = '연동 방송 ' + randomUUID().slice(0, 8)
    const channelId = randomUUID().slice(0, 8)
    await login(page, 'seller')
    await page.getByRole('link', { name: '방송 관리', exact: true }).click()
    await page.getByRole('link', { name: '+ 방송 등록', exact: true }).click()
    await page.getByLabel('방송 제목', { exact: true }).fill(title)
    await page
      .getByLabel('AWS IVS 채널 ARN', { exact: true })
      .fill('arn:aws:ivs:ap-northeast-2:123456789012:channel/' + channelId)
    await page.getByLabel('예정 시작 시각', { exact: true }).fill('2026-10-06T18:00')
    await page
      .getByLabel('AWS IVS 시청 연결 정보', { exact: true })
      .fill('https://stub.live-video.net/' + channelId + '.m3u8')
    await page.getByRole('button', { name: '방송 등록', exact: true }).click()
    await expect(page.getByRole('heading', { name: '방송 편집' })).toBeVisible()
    const liveId = new URL(page.url()).pathname.split('/').pop()!
    await page.getByLabel('방송 제목', { exact: true }).fill(title + ' 수정')
    await page.getByRole('button', { name: '기본정보 저장', exact: true }).click()
    await expect(page.getByText('방송 기본정보를 저장했어요.', { exact: true })).toBeVisible()
    const select = page.getByRole('combobox', { name: '연결할 상품' })
    await select.selectOption(f.productId)
    await page.getByRole('button', { name: '상품 연결', exact: true }).click()
    await expect(page.getByRole('button', { name: f.name + ' 아래로', exact: true })).toBeVisible()
    await select.selectOption(f2.productId)
    await page.getByRole('button', { name: '상품 연결', exact: true }).click()
    await expect(page.getByRole('button', { name: f.name + ' 아래로', exact: true })).toBeEnabled()
    await page.getByRole('button', { name: f.name + ' 아래로', exact: true }).click()
    await expect(page.getByText('노출 순서를 저장했어요.', { exact: true })).toBeVisible()
    const links = await request.get(`/api/live/v1/seller/broadcasts/${liveId}/products`, {
      headers: f.headers,
    })
    expect(String((await links.json()).data[0].productId)).toBe(f2.productId)
    const secondRow = page
      .locator('[class*=linked]')
      .filter({ hasText: f2.name })
      .filter({ has: page.getByRole('button', { name: '해제', exact: true }) })
      .last()
    await secondRow.getByRole('button', { name: '해제', exact: true }).click()
    await expect(page.getByRole('button', { name: f2.name + ' 아래로', exact: true })).toHaveCount(
      0,
    )
    await page.getByRole('button', { name: '방송 시작', exact: true }).click()
    await expect(page.getByRole('button', { name: '방송 종료', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '해제', exact: true })).toBeDisabled()
    const viewerContext = await browser.newContext()
    const viewer = await viewerContext.newPage()
    await viewer.goto(new URL(`/lives/${liveId}`, page.url()).href)
    await viewer.getByRole('tab', { name: '채팅', exact: true }).click()
    await expect(viewer.getByRole('button', { name: '좋아요 보내기' })).toBeDisabled()
    await expect(viewer.getByText('최근 50개 채팅 · 실시간 연결됨', { exact: true })).toBeVisible()
    const user = await bearer(request, 'user')
    const sent = await request.post(`/api/live/v1/broadcasts/${liveId}/chats`, {
      headers: user,
      data: { content: '익명 시청자도 채팅을 조회합니다' },
    })
    expect(sent.ok()).toBeTruthy()
    await expect(viewer.getByText('익명 시청자도 채팅을 조회합니다', { exact: true })).toBeVisible()
    await viewer.getByRole('link', { name: '로그인하고 참여하기' }).click()
    await viewer.getByLabel('아이디 또는 이메일').fill('user')
    await viewer.getByLabel('비밀번호', { exact: true }).fill('user')
    await viewer.getByRole('button', { name: '로그인', exact: true }).click()
    await expect(viewer.getByRole('heading', { name: title + ' 수정', exact: true })).toBeVisible()
    await viewer.getByRole('tab', { name: '채팅', exact: true }).click()
    await viewer.getByLabel('채팅 입력').fill('프론트에서 전송한 채팅')
    await viewer.getByRole('button', { name: '전송', exact: true }).click()
    await expect(viewer.getByText('프론트에서 전송한 채팅', { exact: true })).toBeVisible()
    await viewer.getByRole('button', { name: '좋아요 보내기' }).click()
    await expect(viewer.getByText('좋아요 1', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '방송 종료', exact: true }).click()
    await page.getByRole('button', { name: '종료 확정', exact: true }).click()
    await expect(viewer.getByText('방송이 종료되었어요', { exact: true })).toBeVisible()
    await expect(viewer.getByRole('button', { name: '전송', exact: true })).toBeDisabled()
    await expect(viewer.getByRole('button', { name: '좋아요 취소', exact: true })).toBeDisabled()
    await viewer.screenshot({ path: 'test-artifacts/kind-live-chat.png', fullPage: true })
    await viewerContext.close()
  },
)
