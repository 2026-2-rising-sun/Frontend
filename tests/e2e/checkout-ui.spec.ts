import { test, expect } from '@playwright/test'
import { fail, fakeAuthentication, fakeCore, item, login, ok, order, soon } from './support/fakeOrders'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/notification/**', route => route.fulfill({ json: { success: true, data: { unreadCount: 0 } } }))
})

const agree = '주문 내용을 확인했으며 결제에 동의합니다'
const cartRow = (id: number, quantity: number) => ({ skuId: id, productId: id, quantity, unitPrice: 10000, available: 9, status: 'ORDERABLE', product: { version: 3, name: `상품 ${id}`, imageUrl: null, options: [] } })

test('장바구니 주문은 응답을 잃어도 같은 키로 한 번만 만들고, 결제·승인 유실·새로고침 뒤에도 완료까지 이어진다', async ({ page }) => {
  let loseCreate = true; let loseApproval = true
  await fakeAuthentication(page)
  const { orders, sent } = await fakeCore(page, {
    cart: [cartRow(1, 2), cartRow(2, 1), cartRow(3, 1)],
    async on(route, call) {
      if (loseCreate && call.method === 'POST' && call.path.endsWith('/v1/orders')) { await route.abort('connectionreset'); return true }
      if (loseApproval && call.path.endsWith('/approval')) { orders[0].status = 'PROCESSING'; await route.abort('connectionreset'); return true }
      return false
    },
  })
  await login(page)
  await page.goto('/cart')
  await page.getByLabel('상품 3 선택').uncheck()
  await page.getByRole('link', { name: '2개 주문하기', exact: true }).click()
  await expect(page.getByText(/서버 응답을 확인하지 못했어요/)).toBeVisible()
  expect(sent('POST', '/v1/orders')).toHaveLength(1)
  loseCreate = false
  await page.reload()
  await expect(page).toHaveURL(/\/order-sheets\/PG-1$/)
  const creates = sent('POST', '/v1/orders')
  expect(creates).toHaveLength(2)
  expect(creates[0].key).toBeTruthy(); expect(creates[1].key).toBe(creates[0].key)
  expect(creates[1].body).toEqual({ cartOrder: true, items: [{ skuId: 1, productVersion: 3, quantity: 2 }, { skuId: 2, productVersion: 3, quantity: 1 }] })
  // 주문자 이름·연락처는 받지 않는다.
  await expect(page.getByLabel('연락처')).toHaveCount(0)

  await page.getByLabel(agree).check()
  await page.getByRole('button', { name: /원 결제하기$/ }).click()
  await expect(page.getByText('결제 결과를 확인하고 있어요', { exact: true })).toBeVisible()
  expect(sent('POST', '/checkout')[0].body).toEqual({ amount: 30000 })
  expect(sent('POST', '/approval')[0].body).toEqual({ paymentKey: 'test-key', pgOrderId: 'pg-PG-1' })
  await page.reload()
  await expect(page.getByText('결제 결과를 확인하고 있어요', { exact: true })).toBeVisible()
  loseApproval = false; orders[0].status = 'PAID'
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/PG-1\?completed=1$/)
  expect(sent('POST', '/approval')).toHaveLength(1)
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => /create-order|approval|payment-widget/.test(key)))).toEqual([])
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('결제 전 수량 변경은 같은 주문번호를, 결제 대기 중 변경은 새 주문번호를 쓰고 이전 번호의 인증 결과를 지운다', async ({ page }) => {
  const { core, sent } = await fakeCore(page, { orders: [order('PG-A', { items: [item(1, { memberCouponId: 'c1', discountAmount: 1000 }), item(2)] })] })
  await login(page); await page.goto('/order-sheets/PG-A')
  const first = page.getByRole('group', { name: '상품 1', exact: true })
  await page.getByLabel(agree).check()
  await first.getByRole('button', { name: '수량 늘리기' }).click()
  await expect(page.getByText('29,000원', { exact: true })).toBeVisible()
  // 금액이 바뀌면 동의를 다시 받는다.
  await expect(page.getByLabel(agree)).not.toBeChecked()
  expect(sent('PUT', '/PG-A/items')[0].body).toEqual({ items: [
    { skuId: 1, productVersion: 3, quantity: 2, memberCouponId: 'c1' }, { skuId: 2, productVersion: 3, quantity: 1, memberCouponId: null },
  ] })
  await expect(page).toHaveURL(/PG-A$/)
  Object.assign(core.orders[0], { status: 'PENDING', expiresAt: soon() })
  await page.evaluate(() => sessionStorage.setItem('sheet:buyer:PG-A:approval', JSON.stringify({ paymentKey: 'old', pgOrderId: 'old', amount: 1 })))
  await page.reload()
  await expect(page.getByText(/안에 결제해 주세요/)).toBeVisible()
  await first.getByRole('button', { name: '수량 늘리기' }).click()
  await expect(page).toHaveURL(/PG-1-new$/)
  await expect(page.getByText(/안에 결제해 주세요/)).toHaveCount(0)
  await expect(page.getByText('39,000원', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('sheet:buyer:PG-A:approval'))).toBeNull()
  // 새 번호로 옮긴 뒤 없어진 이전 번호를 다시 조회하지 않는다.
  const changed = core.calls.findLastIndex(call => call.method === 'PUT')
  expect(core.calls.slice(changed + 1).filter(call => call.path.endsWith('/orders/PG-A'))).toEqual([])
})

test('결제 대기 주문을 바꾼 응답을 잃어 이전 번호가 없어지면 주문서를 치우고, 일시 오류면 그대로 둔다', async ({ page }) => {
  let failure: 'unavailable' | 'lost' | null = null
  const { core } = await fakeCore(page, {
    orders: [order('PG-A', { status: 'PENDING', expiresAt: soon() })],
    on: async (route, { method }) => {
      if (method === 'GET' && failure === 'unavailable' && route.request().url().endsWith('/orders/PG-A')) { await fail(route, 503, 'SERVICE_UNAVAILABLE', '잠시 후 다시 시도해 주세요.'); return true }
      if (method !== 'PUT') return false
      if (failure === 'lost') core.orders[0].orderNumber = 'PG-B' // 서버는 처리했고 응답만 사라진다.
      await route.abort('failed')
      return true
    },
  })
  await login(page); await page.goto('/order-sheets/PG-A')
  await page.evaluate(() => sessionStorage.setItem('sheet:buyer:PG-A:approval', JSON.stringify({ paymentKey: 'old', pgOrderId: 'old', amount: 1 })))
  const more = page.getByRole('button', { name: '수량 늘리기' })
  await expect(more).toBeEnabled()
  failure = 'unavailable'
  await more.click()
  await expect(page.getByText(/서버 응답을 확인하지 못했어요/)).toBeVisible()
  await expect(page.getByRole('button', { name: /원 결제하기$/ })).toBeVisible()

  failure = 'lost'
  await expect(more).toBeEnabled()
  await more.click()
  await expect(page.getByText('주문을 찾을 수 없습니다.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /원 결제하기$/ })).toHaveCount(0)
  await expect(page.getByText(/안에 결제해 주세요/)).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('link', { name: '장바구니', exact: true })).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: '주문 내역', exact: true })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('sheet:buyer:PG-A:approval'))).toBeNull()
})

test('결제 금액이 바뀌었으면 결제창을 열지 않고 바뀐 금액을 보여 준 뒤 다시 결제한다', async ({ page }) => {
  let windows = 0
  await fakeAuthentication(page, () => { windows++; return 'authenticated' })
  const { core, sent } = await fakeCore(page, { orders: [order('PG-A')] })
  await login(page); await page.goto('/order-sheets/PG-A')
  await page.getByLabel(agree).check()
  core.orders[0].items[0].unitPrice = 12000
  await page.getByRole('button', { name: /원 결제하기$/ }).click()
  await expect(page.getByText('결제 금액이 변경되었습니다. 바뀐 금액을 확인해 주세요.')).toBeVisible()
  await expect(page.getByLabel(agree)).not.toBeChecked()
  expect(windows).toBe(0)
  await page.getByLabel(agree).check()
  await page.getByRole('button', { name: /원 결제하기$/ }).click()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()
  expect(sent('POST', '/checkout').map(call => call.body)).toEqual([{ amount: 10000 }, { amount: 12000 }])
})

test('결제하기 응답에 결제창이 없으면 열지 않고 주문 상태를 보여 준다', async ({ page }) => {
  let windows = 0
  await fakeAuthentication(page, () => { windows++; return 'authenticated' })
  const { core } = await fakeCore(page, { orders: [order('PG-A')], async on(route, call) {
    if (!call.path.endsWith('/checkout')) return false
    core.orders[0].status = 'PROCESSING'; await ok(route, { status: 'PROCESSING', paymentWindow: null }); return true
  } })
  await login(page); await page.goto('/order-sheets/PG-A'); await page.getByLabel(agree).check()
  await page.getByRole('button', { name: /원 결제하기$/ }).click()
  await expect(page.getByText('결제 결과를 확인하고 있어요', { exact: true })).toBeVisible()
  expect(windows).toBe(0)
})

test('승인이 거절되면 사유를 보여 주고 새 결제창으로 다시 결제한다', async ({ page }) => {
  let declines = 1
  await fakeAuthentication(page)
  const { sent } = await fakeCore(page, { orders: [order('PG-A')], async on(route, call) {
    if (!call.path.endsWith('/approval') || !declines) return false
    declines--; await ok(route, { status: 'PENDING', declineMessage: '한도를 초과했습니다.' }); return true
  } })
  await login(page); await page.goto('/order-sheets/PG-A'); await page.getByLabel(agree).check()
  const pay = page.getByRole('button', { name: /원 결제하기$/ })
  await pay.click()
  await expect(page.getByText('한도를 초과했습니다.')).toBeVisible()
  await expect(page.getByRole('button', { name: '결제 결과 다시 확인' })).toHaveCount(0)
  await pay.click()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()
  expect(sent('POST', '/checkout')).toHaveLength(2); expect(sent('POST', '/approval')).toHaveLength(2)
})

test('승인 응답이 EXPIRED 면 완료 화면 대신 만료 화면과 사유를 보여 준다', async ({ page }) => {
  await fakeAuthentication(page)
  const { core } = await fakeCore(page, { orders: [order('PG-A')], async on(route, call) {
    if (!call.path.endsWith('/approval')) return false
    core.orders[0].status = 'EXPIRED'; await ok(route, { status: 'EXPIRED', declineMessage: '승인 기한이 지났어요.' }); return true
  } })
  await login(page); await page.goto('/order-sheets/PG-A'); await page.getByLabel(agree).check()
  await page.getByRole('button', { name: /원 결제하기$/ }).click()
  await expect(page.getByText('주문 기한이 지났어요', { exact: true })).toBeVisible()
  await expect(page.getByText('승인 기한이 지났어요.')).toBeVisible()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toHaveCount(0)
})

for (const outcome of ['cancelled', 'failed', 'expired'] as const) {
  test(`결제창 ${outcome} 결과는 승인을 보내지 않는다`, async ({ page }) => {
    const { core, sent } = await fakeCore(page, { orders: [order('PG-A')] })
    await fakeAuthentication(page, () => { if (outcome !== 'expired') return outcome; core.orders[0].status = 'EXPIRED'; return 'authenticated' })
    await login(page); await page.goto('/order-sheets/PG-A'); await page.getByLabel(agree).check()
    await page.getByRole('button', { name: /원 결제하기$/ }).click()
    const message = { cancelled: '결제를 취소했어요.', failed: '결제 인증에 실패했어요. 승인 요청은 보내지 않았어요.', expired: '주문 기한이 지났어요' }[outcome]
    await expect(page.getByText(message, { exact: true })).toBeVisible()
    expect(sent('POST', '/approval')).toHaveLength(0)
  })
}

test('결제를 확인하지 못하고 만료된 주문은 환불됐다고 단정하지 않고, 새 키로 새 주문을 만든다', async ({ page }) => {
  const { sent } = await fakeCore(page, { orders: [order('PG-A', { status: 'EXPIRED', paymentUnconfirmed: true })] })
  await login(page); await page.goto('/order-sheets/PG-A')
  await expect(page.getByText('결제된 금액이 있으면 환불해 드려요.')).toBeVisible()
  await expect(page.getByText(/환불했어요|환불이 완료/)).toHaveCount(0)
  await page.getByRole('button', { name: '다시 주문하기' }).click()
  await expect(page).toHaveURL(/\/order-sheets\/PG-1$/)
  expect(sent('POST', '/v1/orders')).toHaveLength(1)
  expect(sent('POST', '/v1/orders')[0].key).toBeTruthy()
})

test('결제 확인 중이면 최대 5분 동안 다시 조회하고 멈춘다', async ({ page }) => {
  const { sent } = await fakeCore(page, { orders: [order('PG-A', { status: 'PROCESSING', expiresAt: soon() })] })
  await login(page)
  await page.clock.install()
  await page.goto('/order-sheets/PG-A')
  await expect(page.getByText('결제 결과를 확인하고 있어요', { exact: true })).toBeVisible()
  const gets = () => sent('GET', '/orders/PG-A').length
  for (let minute = 0; minute < 4; minute++) for (let step = 0; step < 30; step++) { const before = gets(); await page.clock.runFor(2000); await expect.poll(gets).toBeGreaterThan(before) }
  await expect(page.getByText(/결제 결과 확인이 늦어지고 있어요/)).toHaveCount(0)
  for (let step = 0; step < 35; step++) { await page.clock.runFor(2000); await page.waitForTimeout(20) }
  await expect(page.getByText(/결제 결과 확인이 늦어지고 있어요/)).toBeVisible()
  const stopped = gets(); await page.clock.runFor(20000); expect(gets()).toBe(stopped)
  await page.getByRole('button', { name: '다시 확인' }).click()
  await expect.poll(gets).toBeGreaterThan(stopped)
})

test('방송 화면처럼 상품만 넘긴 주문 주소는 옵션을 고르도록 상품 상세로 보내고, 주문할 수 없는 상품은 이유를 보여 준다', async ({ page }) => {
  await fakeCore(page, { async on(route, call) {
    if (call.method !== 'POST' || !call.path.endsWith('/v1/orders')) return false
    await fail(route, 409, 'PRODUCT_NOT_ORDERABLE', '지금 주문할 수 없는 상품이 있습니다.'); return true
  } })
  await login(page)
  await page.goto('/checkout?productId=7&quantity=1'); await expect(page).toHaveURL(/\/products\/7$/)
  await page.goto('/checkout?skuId=1&productVersion=3&quantity=1')
  await expect(page.getByText('지금 주문할 수 없는 상품이 있습니다.')).toBeVisible()
})

test('지운 옛 결제 화면(결제 묶음·단건 주문) 주소는 옛 API를 부르지 않고 404 화면이다', async ({ page }) => {
  const legacyCalls: string[] = []
  await page.route(/\/api\/(member|commercecore|notification)\//, async route => {
    const path = new URL(route.request().url()).pathname
    const json = (body: unknown) => route.fulfill({ json: body })
    const isLegacyCall = path.includes('/payment-groups') || path.endsWith('/orders/OD-OLD')
    if (isLegacyCall) legacyCalls.push(path)
    if (path.includes('/auth/')) {
      return json({ success: true, data: { accessToken: 'token', refreshToken: 'refresh' } })
    }
    if (path.endsWith('/members/me')) {
      return json({
        success: true,
        data: { memberId: 'buyer', displayName: '회원', email: 'buyer@test.dev', roles: ['USER'] },
      })
    }
    if (path.endsWith('/unread-count')) return json({ success: true, data: { unreadCount: 0 } })
    return route.fulfill({ status: 404 })
  })
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  for (const path of ['/payment-groups/PG-OLD', '/orders/OD-OLD']) {
    await page.goto(path)
    await expect(page.getByText('페이지를 찾을 수 없어요', { exact: true })).toBeVisible()
  }
  expect(legacyCalls).toEqual([])
})

test('실 위젯 provider의 SDK 인터페이스 대역에서 렌더→리다이렉트→Core승인을 검증한다', async ({ page }) => {
  const referrers: string[] = []
  page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api/')) referrers.push(r.headers().referer ?? '') })
  const { core, sent } = await fakeCore(page, { orders: [order('OS-sdk', { status: 'PENDING', expiresAt: soon(), items: [item(1, { unitPrice: 4000 })] })], async on(route, call) {
    if (!call.path.endsWith('/approval')) return false
    core.orders[0].status = 'PROCESSING'; await ok(route, { status: 'PROCESSING', declineMessage: null }); return true
  } })
  await login(page); await page.goto('/order-sheets/OS-sdk'); await expect(page.getByText(/안에 결제해 주세요/)).toBeVisible()
  await page.evaluate(async()=>{
    const {tossWidgetAuthentication}=await import('/src/features/commerce/tossWidgetAuthentication.ts')
    const calls:string[]=[];const save=()=>sessionStorage.setItem('SDK_INTERFACE_DOUBLE:calls',JSON.stringify(calls))
    const provider=tossWidgetAuthentication({memberId:()=> 'buyer',configuration:async()=>({clientKey:'test_gck_SDK_INTERFACE_DOUBLE',customerKey:'SDK_INTERFACE_DOUBLE_CUSTOMER'}),load:async()=>({widgets:()=>({
      setAmount:async({value,currency}:{value:number;currency:string})=>{if(value!==4000||currency!=='KRW')throw new Error('금액누락');calls.push('setAmount');save()},
      renderPaymentMethods:async({selector}:{selector:string})=>{document.querySelector(selector)!.textContent='SDK 인터페이스 대역 — 실제 SDK/PG 아님';calls.push('renderPaymentMethods');save();return{destroy:async()=>undefined}},
      renderAgreement:async()=>{calls.push('renderAgreement');save();return{destroy:async()=>undefined}},
      requestPayment:async(input:{orderId:string;successUrl:string;failUrl:string})=>{if(input.orderId!=='pg-sdk')throw new Error('ID변경');calls.push('requestPayment');save();window.location.assign(input.successUrl+'&paymentKey=SDK_INTERFACE_DOUBLE_ONLY&orderId=pg-sdk&amount=4000')},
    })})as never})
    void provider.authenticate({orderNumber:'OS-sdk',pgOrderId:'pg-sdk',amount:4000})
  })
  await expect(page.getByRole('dialog', { name: '결제 수단 선택' })).toBeVisible(); expect(sent('POST', '/approval')).toHaveLength(0)
  await page.getByRole('button', { name: '결제하기', exact: true }).click()
  await expect(page.getByText('결제 결과를 확인하고 있어요', { exact: true })).toBeVisible()
  expect(sent('POST', '/approval').map(call => call.body)).toEqual([{ paymentKey: 'SDK_INTERFACE_DOUBLE_ONLY', pgOrderId: 'pg-sdk' }])
  expect(page.url()).not.toContain('paymentKey'); expect(referrers.every(x => !x.includes('paymentKey'))).toBe(true)
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('SDK_INTERFACE_DOUBLE:calls') ?? '[]'))).toEqual(['setAmount', 'renderPaymentMethods', 'renderAgreement', 'requestPayment'])
  core.orders[0].status = 'PAID'
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()
  await page.reload(); await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()
  expect(sent('POST', '/approval')).toHaveLength(1)
})

test('기본 앱 위젯 설정(ANONYMOUS 고객키)으로 provider가 SDK를 열고 위젯 공개키가 아니면 SDK를 부르지 않는다',async({page})=>{
  await page.route(/\/api\//,route=>route.fulfill({status:401,json:{}}))
  await page.goto('/login')
  const result=await page.evaluate(async()=>{
    const {tossWidgetAuthentication}=await import('/src/features/commerce/tossWidgetAuthentication.ts')
    const {widgetConfigurationFromKey}=await import('/src/features/commerce/tossWidgetConfiguration.ts')
    const run=async(clientKey:string)=>{
      // main.tsx와 같은 설정 공급자를 쓰고, SDK는 인터페이스 대역으로 바꾼다. 결제수단 렌더 단계에서 중단한다.
      const seen:{loaded?:string;customerKey?:string}={};const controller=new AbortController()
      const provider=tossWidgetAuthentication({memberId:()=>'anonymous-member',configuration:widgetConfigurationFromKey(clientKey).paymentWidgetConfiguration!,load:async(key:string)=>{seen.loaded=key;return{widgets:({customerKey}:{customerKey:string})=>{seen.customerKey=customerKey;return{
        setAmount:async()=>{controller.abort()},renderPaymentMethods:async()=>({destroy:async()=>undefined}),renderAgreement:async()=>({destroy:async()=>undefined}),requestPayment:async()=>undefined}}}as never}})
      try{const result=await provider.authenticate({signal:controller.signal,orderNumber:'OS-anonymous',pgOrderId:'pg-anonymous',amount:4000});return{...seen,result}}catch(cause){return{...seen,error:(cause as Error).message}}
    }
    return{anonymous:await run('test_gck_SDK_INTERFACE_DOUBLE'),wrongKey:await run('test_ck_SDK_INTERFACE_DOUBLE')}
  })
  expect(result.anonymous).toEqual({loaded:'test_gck_SDK_INTERFACE_DOUBLE',customerKey:'@@ANONYMOUS',result:null})
  expect(result.wrongKey).toEqual({error:'위젯 공개키와 고객키 설정을 확인해 주세요.'})
  await expect(page.getByRole('dialog',{name:'결제 수단 선택'})).toHaveCount(0)
})

test('위젯 실패 URL에 orderId가 없어도 주문으로 복원하며 승인·자동취소하지 않는다',async({page})=>{
  let mutations=0
  await page.route(/\/api\/(member|commercecore)\//,route=>{
    const path=new URL(route.request().url()).pathname
    if(path.includes('/auth/'))return route.fulfill({json:{success:true,data:{accessToken:'test',refreshToken:'refresh'}}})
    if(path.endsWith('/members/me'))return route.fulfill({json:{success:true,data:{memberId:'widget-fail-member',email:'user@test.dev',displayName:'회원',roles:['USER']}}})
    if(route.request().method()==='POST')mutations++
    return route.fulfill({status:404})
  })
  await page.goto('/login');await page.getByLabel('아이디 또는 이메일').fill('user@test.dev');await page.getByLabel('비밀번호',{exact:true}).fill('password');await page.getByRole('button',{name:'로그인',exact:true}).click();await expect(page.getByRole('heading',{name:'마이페이지',exact:true})).toBeVisible()
  const url=await page.evaluate(async()=>{const {beginWidgetReturn}=await import('/src/features/commerce/widgetReturn.ts');return beginWidgetReturn({memberId:'widget-fail-member',orderNumber:'OS-fail',pgOrderId:'pg-fail',amount:4000},window.location.origin).failUrl})
  await page.goto(url+'&code=PAY_PROCESS_CANCELED');await expect(page.getByText('결제를 취소했어요.')).toBeVisible();expect(page.url()).not.toContain('state=');expect(mutations).toBe(0)
})

test('주문서·주문 상세·영수증은 서버가 준 배송비 줄을 보여 주고, 영수증은 배송비만 있어도 상세를 펼친다', async ({ page }) => {
  const sheet = order('PG-SHIP', { shippingFee: 3000, items: [item(1)] })
  const paid = order('PG-PAID', { status: 'PAID', shippingFee: 3000, items: [item(2, { status: 'PAID' })] })
  const free = order('PG-FREE', { status: 'PAID', items: [item(3, { status: 'PAID' })] })
  await fakeCore(page, { orders: [sheet, paid, free] })
  await login(page)
  await page.goto('/order-sheets/PG-SHIP')
  await expect(page.getByText('배송비', { exact: true })).toBeVisible()
  await expect(page.getByText('13,000원', { exact: true })).toBeVisible()
  await page.goto('/order-sheets/PG-PAID?completed=1')
  await expect(page.getByText('배송비', { exact: true })).toBeVisible()
  await expect(page.getByText('13,000원', { exact: true }).first()).toBeVisible()
  await page.goto('/order-sheets/PG-FREE')
  await expect(page.getByText('배송비', { exact: true })).toHaveCount(0)
})
