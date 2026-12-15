import { test, expect } from '@playwright/test'
test.beforeEach(async ({ page }) => {
  await page.route('**/api/notification/**', route => route.fulfill({ json: { success: true, data: { unreadCount: 0 } } }))
})
test('바로 구매 수량 변경 중에는 이전 견적으로 주문하지 않는다', async ({ page }) => {
  let release!: () => void
  const delayed = new Promise<void>(resolve => { release = resolve })
  let creates = 0
  await page.route(/\/api\/(member|commercecore|catalog|live)\//, async route => {
    const request = route.request(); const url = new URL(request.url())
    if (url.pathname.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'token', refreshToken: 'refresh' } } })
    if (url.pathname.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: 'buyer', email: 'buyer@test.dev', displayName: '회원', roles: ['USER'] } } })
    if (url.pathname.endsWith('/order-sheets/active')) return route.fulfill({ status: 204 })
    if (url.pathname.endsWith('/payment-groups/active')) return route.fulfill({ status: 204 })
    if (url.pathname.endsWith('/products/1')) return route.fulfill({ json: { productId: 1, name: '상품', mainImageUrl: null, salesStatus: 'ON_SALE', price: 10000, available: 5 } })
    if (url.pathname.endsWith('/orders/checkout')) {
      if (url.searchParams.get('quantity') === '2') {
        await delayed
        return route.fulfill({ status: 409, json: { code: 'CONFLICT', message: '최신 가격을 확인해 주세요.' } })
      }
      return route.fulfill({ json: { skuId: 101, available: 5, productName: '상품', unitPrice: 10000, totalAmount: 10000, orderable: true, reason: null } })
    }
    if (url.pathname.endsWith('/orders') && request.method() === 'POST') creates++
    return route.fulfill({ status: 404 })
  })
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click(); await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto('/checkout?productId=1&quantity=1')
  await page.getByLabel('연락처').fill('01012345678'); await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const submit = page.getByRole('button', { name: '결제하기', exact: true })
  await expect(submit).toBeEnabled()
  await page.getByRole('button', { name: '수량 늘리기' }).click()
  await expect(submit).toBeDisabled()
  release()
  await expect(page.getByRole('alert').filter({ hasText: '최신 금액을 확인하지 못했어요' })).toBeVisible()
  await expect(submit).toBeDisabled()
  expect(creates).toBe(0)
})
test('상품 그룹의 버전·선택을 새 주문서에 보존하고 인증 뒤에만 승인하며 응답유실·새로고침을 복구한다', async ({ page }) => {
  let status = 'PENDING'; let approvals = 0; let created = false
  let createBody: Record<string, unknown> = {}; const quotes: unknown[] = []
  const cart = [{ id: 11, productId: 41, skuId: 71, quantity: 2, version: 0 }, { id: 12, productId: 42, skuId: 72, quantity: 1, version: 0 }]
  const expiresAt = new Date(Date.now() + 600000).toISOString()
  const processingExpiresAt = new Date(Date.now() + 1200000).toISOString()
  const payment = () => ({
    orderNumber: 'OS-1',
    orderStatus: status,
    paymentId: 9,
    paymentStatus: status === 'PROCESSING' ? 'UNKNOWN' : status === 'PAID' ? 'APPROVED' : 'CREATED',
    pgProvider: 'TOSS',
    pgOrderId: 'pg-latest',
    amount: 25000,
    expiresAt,
    processingExpiresAt: status === 'PENDING' ? null : processingExpiresAt,
    refundStatus: null,
  })
  const view = () => ({
    order: {
      orderNumber: 'OS-1',
      status,
      totalAmount: 25000,
      discountAmount: 0,
      payableAmount: 25000,
      expiresAt,
      processingExpiresAt: payment().processingExpiresAt,
      items: cart.map(i => ({
        orderItemId: i.id + 100,
        skuId: i.skuId,
        productId: i.productId,
        productName: '상품 ' + i.productId,
        unitPrice: i.id === 11 ? 10000 : 5000,
        quantity: i.quantity,
        payableAmount: (i.id === 11 ? 10000 : 5000) * i.quantity,
        sourceCartItemId: i.id,
        sourceCartVersion: i.version,
      })),
    },
    payment: payment(),
  })
  await page.route('http://127.0.0.1:57040/fixture/authentications', route => { const input=route.request().postDataJSON(); expect(input.pgOrderId).toBe('pg-latest'); return route.fulfill({json:{label:'PG_AUTH_DOUBLE',outcome:'authenticated',paymentKey:'authenticated-only',orderId:input.pgOrderId,amount:input.amount}}) })
  await page.route(/\/api\/(member|commercecore|catalog|live)\//, async route => {
    const request=route.request(); const path=new URL(request.url()).pathname; const json=(body:unknown)=>route.fulfill({json:body})
    if(path.includes('/auth/'))return json({success:true,data:{accessToken:'test-token',refreshToken:'test-refresh'}})
    if(path.endsWith('/members/me'))return json({success:true,data:{memberId:'buyer',displayName:'회원',email:'user@test.dev',roles:['USER']}})
    if(path.endsWith('/order-sheets/active'))return created?json(view()):route.fulfill({status:204})
    if(path.endsWith('/payment-groups/active'))return route.fulfill({status:204})
    if(path.endsWith('/cart/items/11')&&request.method()==='PATCH'){cart[0].quantity=request.postDataJSON().quantity;cart[0].version++;return json(cart[0])}
    if(path.endsWith('/cart/items'))return json(cart.map(i=>({productId:i.productId,productName:'상품 '+i.productId,saleEnabled:true,items:[{...i,unitPrice:i.id===11?10000:5000,available:10,purchasable:true}]})))
    if(path.endsWith('/cart/checkout')){quotes.push(request.postDataJSON());return json({items:cart.map(i=>({itemId:i.id,version:i.version,productId:i.productId,productName:'상품 '+i.productId,quantity:i.quantity,unitPrice:i.id===11?10000:5000,totalAmount:i.id===11?20000:5000})),totalAmount:25000,discountAmount:0,payableAmount:25000})}
    if(path.endsWith('/order-sheets')&&request.method()==='POST'){created=true;createBody=request.postDataJSON();return route.abort('connectionreset')}
    if(path.endsWith('/order-sheets/OS-1'))return json(view())
    if(path.endsWith('/payment/checkouts'))return json(payment())
    if(path.endsWith('/payment/approval')){expect(request.postDataJSON()).toEqual({paymentKey:'authenticated-only',pgOrderId:'pg-latest',amount:25000});approvals++;status='PROCESSING';return route.abort('connectionreset')}
    return route.fulfill({status:404})
  })
  await page.goto('/login');await page.getByLabel('아이디 또는 이메일').fill('user@test.dev');await page.getByLabel('비밀번호',{exact:true}).fill('password');await page.getByRole('button',{name:'로그인',exact:true}).click();await expect(page.getByRole('heading',{name:'내 계정',exact:true})).toBeVisible()
  await page.goto('/cart');const total=page.getByRole('region',{name:'장바구니 합계'});await expect(total).toContainText('25,000원')
  await page.getByLabel('상품 42 선택').uncheck();await expect(total).toContainText('20,000원')
  const row=page.locator('section').filter({has:page.getByRole('heading',{name:'상품 41',exact:true})})
  await row.getByRole('button',{name:'수량 늘리기'}).click();await expect(total).toContainText('30,000원');await expect(page.getByLabel('상품 42 선택')).not.toBeChecked()
  await row.getByRole('button',{name:'수량 줄이기'}).click();await expect(total).toContainText('20,000원')
  await page.getByLabel('전체 선택').check();await page.getByRole('link',{name:'선택 상품 주문',exact:true}).click()
  await expect.poll(()=>quotes[0]).toEqual({items:[{itemId:11,version:2},{itemId:12,version:0}]})
  await page.getByLabel('연락처').fill('01012345678');await page.getByLabel('상품별 주문과 통합 결제 금액을 확인했습니다').check();await page.getByRole('button',{name:'통합 주문 만들기'}).click()
  await expect(page).toHaveURL(/order-sheets\/OS-1/);expect(createBody).toMatchObject({cartItems:[{itemId:11,version:2},{itemId:12,version:0}],expectedAmount:25000})
  await expect(page.getByText('결제 인증을 진행해 주세요',{exact:true})).toBeVisible();expect(approvals).toBe(0)
  await page.getByRole('button',{name:'결제 인증하기',exact:true}).click();await expect(page.getByText('결제 결과를 확인하고 있어요',{exact:true})).toBeVisible()
  await page.reload();await expect(page.getByText('결제 결과를 확인하고 있어요',{exact:true})).toBeVisible();expect(approvals).toBe(1)
  // 결제 확인 중(PROCESSING)에만 보이는 '주문 상태 다시 확인'으로 PAID를 받으면 같은 화면이 완료 화면(?completed=1)으로 바뀐다.
  status='PAID'
  await page.getByRole('button',{name:'주문 상태 다시 확인'}).click()
  await expect(page.getByText('주문이 완료되었어요',{exact:true})).toBeVisible()
  await expect(page).toHaveURL(/order-sheets\/OS-1\?completed=1$/)
  await expect(page.getByRole('button',{name:'주문 상태 다시 확인'})).toHaveCount(0)
  expect(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k==='commerce:buyer:sheet-cart'||k==='commerce:buyer:sheet-approval:OS-1'||k==='sheet:buyer:OS-1:approval'))).toEqual([])
  await page.screenshot({path:'test-artifacts/order-sheet-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await page.screenshot({path:'test-artifacts/order-sheet-mobile.png',fullPage:true})
})

test('changing payment group route clears previous purchase actions while the new group fails', async ({ page }) => {
  let mutations = 0
  let release!: () => void
  const delayed = new Promise<void>(resolve => { release = resolve })
  const expiresAt = new Date(Date.now() + 900000).toISOString()
  await page.route(/\/api\/(member|commercecore|catalog|live)\//, async route => {
    const request = route.request(); const path = new URL(request.url()).pathname
    if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'test-token', refreshToken: 'test-refresh' } } })
    if (path.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: '00000000-0000-0000-0000-000000000001', displayName: '회원', email: 'user@test.dev', roles: ['USER'] } } })
    if (path.endsWith('/active')) return route.fulfill({ status: 204 })
    if (path.endsWith('/payment-groups/PG-A')) return route.fulfill({ json: { groupNumber: 'PG-A', status: 'PENDING_PAYMENT', totalAmount: 10000, expiresAt, orders: [], paymentId: null } })
    if (path.endsWith('/payment-groups/PG-B')) { await delayed; return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: '새 결제 묶음을 찾을 수 없어요.' } }) }
    if (request.method() === 'POST' && path.endsWith('/cancel')) mutations++
    return route.fulfill({ status: 404, json: { message: path } })
  })
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('user@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password'); await page.getByRole('button', { name: '로그인', exact: true }).click(); await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto('/payment-groups/PG-A')
  await expect(page.getByRole('button', { name: '전체 주문 취소' })).toBeVisible()
  // 마운트된 앱과 로그인 계정은 유지한 채 경로만 변경한다.
  await page.evaluate(() => { history.pushState({}, '', '/payment-groups/PG-B'); window.dispatchEvent(new PopStateEvent('popstate')) })
  await expect(page).toHaveURL(/\/payment-groups\/PG-B$/)
  await expect(page.getByRole('button', { name: '전체 주문 취소' })).toHaveCount(0)
  await expect(page.getByText('결제 묶음 PG-A', { exact: true })).toHaveCount(0)
  release()
  await expect(page.getByText('새 결제 묶음을 찾을 수 없어요.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '전체 주문 취소' })).toHaveCount(0)
  expect(mutations).toBe(0)
})

test('부분 환불 성공 이력이 있으면 전체 환불을 막고 서버가 확인한 남은 상품만 선택한다', async ({ page }) => {
  await page.route(/\/api\/(member|commercecore|notification)\//, async route => {
    const path = new URL(route.request().url()).pathname
    if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'test-token', refreshToken: 'test-refresh' } } })
    if (path.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: '00000000-0000-0000-0000-000000000001', displayName: '회원', email: 'user@test.dev', roles: ['USER'] } } })
    if (path.endsWith('/unread-count')) return route.fulfill({ json: { success: true, data: { unreadCount: 0 } } })
    if (path.endsWith('/refunds')) return route.fulfill({ json: [{ id: 1, paymentGroupNumber: 'PG-PARTIAL', refundAmount: 5000, cumulativeRefundAmount: 5000, status: 'SUCCESS', requestedAt: '2026-10-17T00:00:00Z', resolvedAt: '2026-10-17T00:00:01Z', targets: [], recovery: null }] })
    if (path.endsWith('/refundable-targets')) return route.fulfill({ json: [{ orderId: 1, cartItemId: 101, productName: '환불 완료 상품', quantity: 1, refundAmount: 5000, refundable: false, unavailableReason: 'ALREADY_REQUESTED' }, { orderId: 2, cartItemId: 102, productName: '남은 상품', quantity: 1, refundAmount: 5000, refundable: true, unavailableReason: null }] })
    if (path.endsWith('/payment-groups/PG-PARTIAL')) return route.fulfill({ json: { groupNumber: 'PG-PARTIAL', status: 'PAID', totalAmount: 10000, payableAmount: 10000, discountAmount: 0, paymentId: 7, expiresAt: null, orders: [] } })
    return route.fulfill({ status: 404 })
  })
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('user@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password'); await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto('/payment-groups/PG-PARTIAL')
  await expect(page.getByText('일부 상품의 환불 이력이 있어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '전체 환불 요청', exact: true })).toHaveCount(0)
  await expect(page.getByText('아래에서 환불 가능한 남은 상품을 선택할 수 있어요.', { exact: true })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: '환불 완료 상품 · 1개' })).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: '남은 상품 · 1개' })).toBeEnabled()
  await expect(page.getByRole('button', { name: '선택 상품 환불 요청', exact: true })).toBeDisabled()
  await page.getByRole('checkbox', { name: '남은 상품 · 1개' }).check()
  await expect(page.getByRole('button', { name: '선택 상품 환불 요청', exact: true })).toBeEnabled()
})

for (const grouped of [false, true]) {
  test(`${grouped ? '예전 결제 묶음' : '예전 단건 주문'}은 결제 버튼 없이 취소만 남기고 삭제된 결제 API를 부르지 않는다`, async ({ page }) => {
    const legacyPayments: string[] = []
    let releaseActive!: () => void
    const activeGate = new Promise<void>(resolve => { releaseActive = resolve })
    page.on('request', r => {
      if (/\/payments(\/|$)/.test(new URL(r.url()).pathname)) {
        legacyPayments.push(r.method() + ' ' + new URL(r.url()).pathname)
      }
    })
    const order = {
      orderNumber: 'OD-OLD', groupNumber: grouped ? 'PG-OLD' : null, status: 'PENDING_PAYMENT',
      productName: '예전 주문 상품', quantity: 1, unitPrice: 1000, totalAmount: 1000,
      discountAmount: 0, payableAmount: 1000, buyerName: '회원', createdAt: '2026-11-09T00:00:00Z',
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    }
    await page.route(/\/api\/(member|commercecore|notification)\//, async route => {
      const path = new URL(route.request().url()).pathname
      const json = (body: unknown) => route.fulfill({ json: body })
      if (path.includes('/auth/')) return json({ success: true, data: { accessToken: 'token', refreshToken: 'refresh' } })
      if (path.endsWith('/members/me')) return json({ success: true, data: { memberId: 'buyer', displayName: '회원', email: 'buyer@test.dev', roles: ['USER'] } })
      if (path.endsWith('/unread-count')) return json({ success: true, data: { unreadCount: 0 } })
      if (path.endsWith('/order-sheets/active')) {
        await activeGate
        return route.fulfill({ status: 204 })
      }
      if (path.endsWith('/payment-groups/active')) {
        return grouped
          ? json({
            groupNumber: 'PG-OLD', status: 'PENDING_PAYMENT', orders: [order], totalAmount: 1000,
            paymentId: null, expiresAt: order.expiresAt,
          })
          : route.fulfill({ status: 204 })
      }
      if (path.endsWith('/orders/OD-OLD')) return json(order)
      if (path.endsWith('/payment-groups/PG-OLD')) {
        return json({
          groupNumber: 'PG-OLD', status: 'PENDING_PAYMENT', orders: [order], totalAmount: 1000,
          paymentId: null, expiresAt: order.expiresAt,
        })
      }
      return route.fulfill({ status: 404 })
    })
    await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password')
    await page.getByRole('button', { name: '로그인', exact: true }).click()
    await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
    await page.goto('/orders/OD-OLD')
    if (grouped) {
      // 진행 중 주문서 확인이 끝나기 전에는 예전 방식 안내를 보여 주지 않는다.
      await expect(page.getByText('결제 방법을 확인하고 있어요', { exact: true })).toBeVisible()
      await expect(page.getByText(/예전 결제 방식/)).toHaveCount(0)
    }
    releaseActive()
    await expect(page.getByText(/예전 결제 방식이라 결제할 수 없어요/)).toBeVisible()
    await expect(page.getByRole('button', { name: '결제하기', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '주문 취소', exact: true }))
      .toHaveCount(grouped ? 0 : 1)
    if (grouped) {
      await page.goto('/payment-groups/PG-OLD')
      await expect(page.getByText('이 주문은 예전 결제 방식이라 결제할 수 없어요. 주문을 취소하고 새로 주문해 주세요.')).toBeVisible()
      await expect(page.getByRole('button', { name: '통합 결제하기', exact: true })).toHaveCount(0)
      await expect(page.getByRole('button', { name: '전체 주문 취소', exact: true })).toBeVisible()
    }
    expect(legacyPayments).toEqual([])
  })
}


test('결제 묶음 번호가 진행 중인 새 주문서면 예전 방식 안내·취소·기한 없이 주문서로 연결한다', async ({ page }) => {
  const expiresAt = new Date(Date.now() + 600000).toISOString()
  const order = {
    orderNumber: 'OI-X', groupNumber: 'PG-X', status: 'PENDING_PAYMENT',
    productName: '새 주문서 상품', quantity: 1, unitPrice: 1000, totalAmount: 1000,
    discountAmount: 0, payableAmount: 1000, buyerName: '회원', createdAt: '2026-12-11T00:00:00Z',
    expiresAt,
  }
  await page.route(/\/api\/(member|commercecore|notification)\//, async route => {
    const path = new URL(route.request().url()).pathname
    const json = (body: unknown) => route.fulfill({ json: body })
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
    if (path.endsWith('/order-sheets/active')) {
      return json({
        order: { orderNumber: 'PG-X' },
        payment: { orderNumber: 'PG-X', orderStatus: 'PENDING' },
      })
    }
    if (path.endsWith('/payment-groups/PG-X')) {
      return json({
        groupNumber: 'PG-X', status: 'PENDING_PAYMENT', orders: [order], totalAmount: 1000,
        paymentId: null, expiresAt,
      })
    }
    return route.fulfill({ status: 404 })
  })
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto('/payment-groups/PG-X')
  await expect(page.getByText('주문서에서 결제를 진행해 주세요', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '주문서에서 결제하기', exact: true }))
    .toHaveAttribute('href', '/order-sheets/PG-X')
  await expect(page.getByText(/예전 결제 방식|예전 방식 주문/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '전체 주문 취소', exact: true })).toHaveCount(0)
  await expect(page.getByText(/결제 가능 시간/)).toHaveCount(0)
})

test('진행 중 주문서 확인이 409로 실패해도 옛 결제 묶음은 전체 취소를 보여 주고, 묶음·주문서 둘 다 없으면 404 화면이다', async ({ page }) => {
  const expiresAt = new Date(Date.now() + 600000).toISOString()
  const order = {
    orderNumber: 'OD-OLD', groupNumber: 'PG-OLD', status: 'PENDING_PAYMENT',
    productName: '예전 주문 상품', quantity: 1, unitPrice: 1000, totalAmount: 1000,
    discountAmount: 0, payableAmount: 1000, buyerName: '회원', createdAt: '2026-11-09T00:00:00Z',
    expiresAt,
  }
  await page.route(/\/api\/(member|commercecore|notification)\//, async route => {
    const path = new URL(route.request().url()).pathname
    const json = (body: unknown) => route.fulfill({ json: body })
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
    // 계약: 옛 진행 주문이 있는 회원의 새 active 조회는 409다.
    if (path.endsWith('/order-sheets/active')) {
      return route.fulfill({
        status: 409,
        json: { code: 'CONFLICT', message: '기존 진행 주문의 연결을 확인해 주세요.' },
      })
    }
    if (path.endsWith('/payment-groups/PG-OLD')) {
      return json({
        groupNumber: 'PG-OLD', status: 'PENDING_PAYMENT', orders: [order], totalAmount: 1000,
        paymentId: null, expiresAt,
      })
    }
    if (path.endsWith('/orders/OD-OLD')) return json(order)
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: '대상을 찾을 수 없습니다.' } })
  })
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto('/payment-groups/PG-OLD')
  await expect(page.getByText('진행 중 주문서를 확인하지 못했어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '전체 주문 취소', exact: true })).toBeVisible()
  await expect(page.getByText('이 주문은 예전 결제 방식이라 결제할 수 없어요. 주문을 취소하고 새로 주문해 주세요.')).toBeVisible()
  await page.goto('/orders/OD-OLD')
  await expect(page.getByText('진행 중 주문서를 확인하지 못했어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '통합 결제 확인', exact: true })).toBeVisible()
  await page.goto('/payment-groups/PG-NONE')
  await expect(page.getByText('찾을 수 없어요', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/payment-groups\/PG-NONE$/)
})

test('Cart 그룹의 가격과 구매불가 표시를 Catalog 조회값으로 덮지 않는다', async ({ page }) => {
  let catalogCalls = 0
  await page.route(/\/api\/(member|commercecore|catalog|live)\//, async route => {
    const path = new URL(route.request().url()).pathname
    const json = (body: unknown) => route.fulfill({ json: body })
    if (path.includes('/auth/')) return json({ success: true, data: { accessToken: 'token', refreshToken: 'refresh' } })
    if (path.endsWith('/members/me')) return json({ success: true, data: { memberId: 'buyer', email: 'buyer@test.dev', displayName: '회원', roles: ['USER'] } })
    if (path.endsWith('/payment-groups/active')) return route.fulfill({ status: 204 })
    if (path.endsWith('/cart/items')) return json([{ productId: 41, productName: '현재 서버 가격', mainImageUrl: null, saleEnabled: false, items: [{ id: 11, skuId: 71, quantity: 2, version: 7, unitPrice: 1200, available: 0, skuStatus: 'SOLD_OUT', purchasable: false }] }])
    if (path.includes('/catalog/')) { catalogCalls++; return json({ productId: 41, name: '오래된 상품', mainImageUrl: null, price: 99999, available: 100, salesStatus: 'ON_SALE' }) }
    return route.fulfill({ status: 404 })
  })
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto('/cart')
  await expect(page.getByRole('heading', { name: '현재 서버 가격', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '장바구니 합계' })).toContainText('2,400원')
  await expect(page.getByText('현재 구매할 수 없는 상품이에요.', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '선택 상품 주문', exact: true })).toHaveAttribute('aria-disabled', 'true')
  expect(catalogCalls).toBe(0)
})

for (const outcome of ['cancelled', 'failed', 'authenticated-after-expiry'] as const) {
  test(`인증 ${outcome} 결과는 승인이나 주문 취소로 바꾸지 않는다`, async ({ page }) => {
    let status='PENDING'; let approvals=0; let cancellations=0
    const payment = () => ({
      orderNumber: 'OS-auth',
      orderStatus: status,
      paymentId: 5,
      paymentStatus: 'CREATED',
      pgProvider: 'TOSS',
      pgOrderId: 'pg-auth',
      amount: 4000,
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      processingExpiresAt: null,
      refundStatus: null,
    })
    await page.route('http://127.0.0.1:57040/fixture/authentications',route=>{
      if(outcome==='authenticated-after-expiry')status='EXPIRED'
      return route.fulfill({json:outcome==='authenticated-after-expiry'?{label:'PG_AUTH_DOUBLE',outcome:'authenticated',paymentKey:'test-key',orderId:'pg-auth',amount:4000}:{label:'PG_AUTH_DOUBLE',outcome}})
    })
    await page.route(/\/api\/(member|commercecore)\//,route=>{
      const path=new URL(route.request().url()).pathname
      if(path.includes('/auth/'))return route.fulfill({json:{success:true,data:{accessToken:'test',refreshToken:'refresh'}}})
      if(path.endsWith('/members/me'))return route.fulfill({json:{success:true,data:{memberId:'auth-member',email:'user@test.dev',displayName:'회원',roles:['USER']}}})
      if(path.endsWith('/payment/approval')){approvals++;return route.fulfill({status:500})}
      if(path.endsWith('/cancel')){cancellations++;return route.fulfill({status:204})}
      if(path.endsWith('/payment/checkouts'))return route.fulfill({json:payment()})
      return route.fulfill({json:{order:{orderNumber:'OS-auth',status,totalAmount:4000,discountAmount:0,payableAmount:4000,items:[]},payment:payment()}})
    })
    await page.goto('/login');await page.getByLabel('아이디 또는 이메일').fill('user@test.dev');await page.getByLabel('비밀번호',{exact:true}).fill('password');await page.getByRole('button',{name:'로그인',exact:true}).click();await expect(page.getByRole('heading',{name:'내 계정',exact:true})).toBeVisible()
    await page.goto('/order-sheets/OS-auth');await page.getByRole('button',{name:'결제 인증하기',exact:true}).click()
    if(outcome==='cancelled')await expect(page.getByText('결제 인증을 취소했어요. 아직 승인 요청은 보내지 않았어요.')).toBeVisible()
    else if(outcome==='failed')await expect(page.getByText('결제 인증에 실패했어요. 승인 요청은 보내지 않았어요.')).toBeVisible()
    else await expect(page.getByText('주문 기한이 지났어요',{exact:true})).toBeVisible()
    expect(approvals).toBe(0);expect(cancellations).toBe(0)
  })
}

test('늦은 승인 환불요청·환불실패·환불성공을 구분하고 새 승인을 허용하지 않는다',async({page})=>{
  let refundStatus='REQUESTED';let approvals=0
  await page.route(/\/api\/(member|commercecore)\//,route=>{
    const path=new URL(route.request().url()).pathname
    if(path.includes('/auth/'))return route.fulfill({json:{success:true,data:{accessToken:'test',refreshToken:'refresh'}}})
    if(path.endsWith('/members/me'))return route.fulfill({json:{success:true,data:{memberId:'late-member',email:'user@test.dev',displayName:'회원',roles:['USER']}}})
    if(path.endsWith('/approval'))approvals++
    return route.fulfill({
      json: {
        order: {
          orderNumber: 'OS-late',
          status: 'EXPIRED',
          totalAmount: 4000,
          discountAmount: 0,
          payableAmount: 4000,
          items: [],
        },
        payment: {
          orderNumber: 'OS-late',
          orderStatus: 'EXPIRED',
          paymentStatus: 'APPROVED',
          refundStatus,
          pgProvider: 'TOSS',
          pgOrderId: 'pg-late',
          amount: 4000,
          expiresAt: new Date(Date.now() - 60000).toISOString(),
          processingExpiresAt: null,
        },
      },
    })
  })
  await page.goto('/login');await page.getByLabel('아이디 또는 이메일').fill('user@test.dev');await page.getByLabel('비밀번호',{exact:true}).fill('password');await page.getByRole('button',{name:'로그인',exact:true}).click();await expect(page.getByRole('heading',{name:'내 계정',exact:true})).toBeVisible()
  await page.goto('/order-sheets/OS-late');await expect(page.getByText('늦은 승인 환불을 기다리고 있어요',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'결제 인증하기',exact:true})).toHaveCount(0)
  refundStatus='FAILED';await page.getByRole('button',{name:'주문 상태 다시 확인'}).click();await expect(page.getByText('늦은 승인 환불 결과를 확인해 주세요',{exact:true})).toBeVisible()
  refundStatus='SUCCEEDED';await page.getByRole('button',{name:'주문 상태 다시 확인'}).click();await expect(page.getByText('늦은 승인 환불이 완료되었어요',{exact:true})).toBeVisible();expect(approvals).toBe(0)
})

test('단건은 견적의 명시적 SKU·쿠폰할인후 금액으로 새 주문서만 준비한다',async({page})=>{
  let created:Record<string,unknown>|null=null;let approvals=0
  const p = {
    orderNumber: 'OS-direct',
    orderStatus: 'PENDING',
    paymentStatus: 'CREATED',
    paymentId: 1,
    pgProvider: 'TOSS',
    pgOrderId: 'pg-direct',
    amount: 6000,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    processingExpiresAt: null,
    refundStatus: null,
  }
  await page.route(/\/api\/(member|commercecore|catalog)\//,route=>{
    const req=route.request();const path=new URL(req.url()).pathname
    if(path.includes('/auth/'))return route.fulfill({json:{success:true,data:{accessToken:'test',refreshToken:'refresh'}}})
    if(path.endsWith('/members/me'))return route.fulfill({json:{success:true,data:{memberId:'direct-member',email:'user@test.dev',displayName:'회원',roles:['USER']}}})
    if(path.endsWith('/active'))return route.fulfill({status:204})
    if(path.endsWith('/me/coupons'))return route.fulfill({json:{success:true,data:[{couponId:'coupon-direct',name:'직접쿠폰',fixedDiscount:2000,status:'AVAILABLE',expiresAt:new Date(Date.now()+86400000).toISOString()}]}})
    if(path.endsWith('/products/41'))return route.fulfill({json:{productId:41,name:'상품41',price:4000,available:20,status:'ON_SALE',mainImageUrl:null}})
    if(path.endsWith('/orders/checkout')){const coupon=new URL(req.url()).searchParams.has('couponId');return route.fulfill({json:{skuId:71,available:20,productName:'상품41',unitPrice:4000,totalAmount:8000,orderable:true,discountAmount:coupon?2000:0,payableAmount:coupon?6000:8000}})}
    if(path.endsWith('/order-sheets')&&req.method()==='POST'){created=req.postDataJSON();return route.fulfill({status:201,json:{order:{orderNumber:'OS-direct',totalAmount:8000,discountAmount:2000,payableAmount:6000,items:[]},payment:p}})}
    if(path.endsWith('/approval'))approvals++
    if(path.endsWith('/order-sheets/OS-direct'))return route.fulfill({json:{order:{orderNumber:'OS-direct',totalAmount:8000,discountAmount:2000,payableAmount:6000,items:[]},payment:p}})
    return route.fulfill({status:404})
  })
  await page.goto('/login');await page.getByLabel('아이디 또는 이메일').fill('user@test.dev');await page.getByLabel('비밀번호',{exact:true}).fill('password');await page.getByRole('button',{name:'로그인',exact:true}).click();await expect(page.getByRole('heading',{name:'내 계정',exact:true})).toBeVisible()
  await page.goto('/checkout?productId=41&quantity=2');await page.getByRole('combobox',{name:'사용할 보유 쿠폰'}).selectOption('coupon-direct');await page.getByLabel('연락처').fill('01012345678');await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check();await page.getByRole('button',{name:'결제하기',exact:true}).click()
  await expect(page).toHaveURL(/order-sheets\/OS-direct/);expect(created).toEqual({items:[{skuId:71,quantity:2}],buyerName:'회원',buyerPhone:'01012345678',expectedAmount:6000,couponId:'coupon-direct',couponSkuId:71});expect(approvals).toBe(0)
})

test('새 주문서 사용자 취소는 한 번 요청하고 서버 취소 상태를 다시 표시한다',async({page})=>{
  let cancelled=false;let calls=0
  await page.route(/\/api\/(member|commercecore)\//,route=>{
    const path=new URL(route.request().url()).pathname
    if(path.includes('/auth/'))return route.fulfill({json:{success:true,data:{accessToken:'test',refreshToken:'refresh'}}})
    if(path.endsWith('/members/me'))return route.fulfill({json:{success:true,data:{memberId:'cancel-member',email:'user@test.dev',displayName:'회원',roles:['USER']}}})
    if(path.endsWith('/cancel')){calls++;cancelled=true;return route.fulfill({status:204})}
    return route.fulfill({
      json: {
        order: {
          orderNumber: 'OS-cancel',
          status: cancelled ? 'CANCELLED' : 'PENDING',
          totalAmount: 4000,
          discountAmount: 0,
          payableAmount: 4000,
          items: [],
        },
        payment: {
          orderNumber: 'OS-cancel',
          orderStatus: cancelled ? 'CANCELLED' : 'PENDING',
          paymentStatus: 'CREATED',
          paymentId: 5,
          pgProvider: 'TOSS',
          pgOrderId: 'pg-cancel',
          amount: 4000,
          expiresAt: new Date(Date.now() + 600000).toISOString(),
          processingExpiresAt: null,
          refundStatus: null,
        },
      },
    })
  })
  await page.goto('/login');await page.getByLabel('아이디 또는 이메일').fill('user@test.dev');await page.getByLabel('비밀번호',{exact:true}).fill('password');await page.getByRole('button',{name:'로그인',exact:true}).click();await expect(page.getByRole('heading',{name:'내 계정',exact:true})).toBeVisible();await page.goto('/order-sheets/OS-cancel')
  await page.getByRole('button',{name:'주문 취소',exact:true}).click();await expect(page.getByText('주문이 취소되었어요',{exact:true})).toBeVisible();expect(calls).toBe(1);await expect(page.getByRole('button',{name:'결제 인증하기',exact:true})).toHaveCount(0)
})

test('실 위젯 provider의 SDK 인터페이스 대역에서 렌더→리다이렉트→Core승인을 검증한다',async({page})=>{
  let status='PENDING';let approvals=0;const referrers:string[]=[]
  const payment = () => ({
    orderNumber: 'OS-sdk',
    orderStatus: status,
    paymentStatus: status === 'PENDING' ? 'CREATED' : 'UNKNOWN',
    paymentId: 1,
    pgProvider: 'TOSS',
    pgOrderId: 'pg-sdk',
    amount: 4000,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    processingExpiresAt: status === 'PENDING' ? null : new Date(Date.now() + 600000).toISOString(),
    refundStatus: null,
  })
  page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/'))referrers.push(r.headers().referer??'')})
  await page.route(/\/api\/(member|commercecore)\//,route=>{
    const path=new URL(route.request().url()).pathname
    if(path.includes('/auth/'))return route.fulfill({json:{success:true,data:{accessToken:'test',refreshToken:'refresh'}}})
    if(path.endsWith('/members/me'))return route.fulfill({json:{success:true,data:{memberId:'sdk-member',email:'user@test.dev',displayName:'회원',roles:['USER']}}})
    if(path.endsWith('/approval')){approvals++;expect(route.request().postDataJSON()).toEqual({paymentKey:'SDK_INTERFACE_DOUBLE_ONLY',pgOrderId:'pg-sdk',amount:4000});status='PROCESSING';return route.fulfill({status:202,json:payment()})}
    return route.fulfill({json:{order:{orderNumber:'OS-sdk',status,totalAmount:4000,discountAmount:0,payableAmount:4000,items:[]},payment:payment()}})
  })
  await page.goto('/login');await page.getByLabel('아이디 또는 이메일').fill('user@test.dev');await page.getByLabel('비밀번호',{exact:true}).fill('password');await page.getByRole('button',{name:'로그인',exact:true}).click();await expect(page.getByRole('heading',{name:'내 계정',exact:true})).toBeVisible();await page.goto('/order-sheets/OS-sdk');await expect(page.getByText('결제 인증을 진행해 주세요',{exact:true})).toBeVisible()
  await page.evaluate(async()=>{
    const {tossWidgetAuthentication}=await import('/src/features/commerce/tossWidgetAuthentication.ts')
    const calls:string[]=[];const save=()=>sessionStorage.setItem('SDK_INTERFACE_DOUBLE:calls',JSON.stringify(calls))
    const provider=tossWidgetAuthentication({memberId:()=> 'sdk-member',configuration:async()=>({clientKey:'test_gck_SDK_INTERFACE_DOUBLE',customerKey:'SDK_INTERFACE_DOUBLE_CUSTOMER'}),load:async()=>({widgets:()=>({
      setAmount:async({value,currency}:{value:number;currency:string})=>{if(value!==4000||currency!=='KRW')throw new Error('금액누락');calls.push('setAmount');save()},
      renderPaymentMethods:async({selector}:{selector:string})=>{document.querySelector(selector)!.textContent='SDK 인터페이스 대역 — 실제 SDK/PG 아님';calls.push('renderPaymentMethods');save();return{destroy:async()=>undefined}},
      renderAgreement:async()=>{calls.push('renderAgreement');save();return{destroy:async()=>undefined}},
      requestPayment:async(input:{orderId:string;successUrl:string;failUrl:string})=>{if(input.orderId!=='pg-sdk')throw new Error('ID변경');calls.push('requestPayment');save();window.location.assign(input.successUrl+'&paymentKey=SDK_INTERFACE_DOUBLE_ONLY&orderId=pg-sdk&amount=4000')},
    })})as never})
    void provider.authenticate({orderNumber:'OS-sdk',pgOrderId:'pg-sdk',amount:4000})
  })
  await expect(page.getByRole('dialog',{name:'결제 수단 선택'})).toBeVisible();expect(approvals).toBe(0);await page.getByRole('button',{name:'선택한 수단으로 인증',exact:true}).click()
  await expect(page.getByText('결제 결과를 확인하고 있어요',{exact:true})).toBeVisible();expect(approvals).toBe(1);expect(page.url()).not.toContain('paymentKey')
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('SDK_INTERFACE_DOUBLE:calls')??'[]'))).toEqual(['setAmount','renderPaymentMethods','renderAgreement','requestPayment']);expect(referrers.every(x=>!x.includes('paymentKey'))).toBe(true)
  status='PAID'
  await page.getByRole('button',{name:'주문 상태 다시 확인'}).click()
  await expect(page.getByText('주문이 완료되었어요',{exact:true})).toBeVisible()
  await page.reload()
  await expect(page.getByText('주문이 완료되었어요',{exact:true})).toBeVisible()
  expect(approvals).toBe(1)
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
  await page.goto('/login');await page.getByLabel('아이디 또는 이메일').fill('user@test.dev');await page.getByLabel('비밀번호',{exact:true}).fill('password');await page.getByRole('button',{name:'로그인',exact:true}).click();await expect(page.getByRole('heading',{name:'내 계정',exact:true})).toBeVisible()
  const url=await page.evaluate(async()=>{const {beginWidgetReturn}=await import('/src/features/commerce/widgetReturn.ts');return beginWidgetReturn({memberId:'widget-fail-member',orderNumber:'OS-fail',pgOrderId:'pg-fail',amount:4000},window.location.origin).failUrl})
  await page.goto(url+'&code=PAY_PROCESS_CANCELED');await expect(page.getByText('결제 인증을 취소했어요. 승인 요청은 보내지 않았어요.')).toBeVisible();expect(page.url()).not.toContain('state=');expect(mutations).toBe(0)
})
