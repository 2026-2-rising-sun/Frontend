import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import { requestIdentity } from '../src/features/commerce/checkoutRecovery'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
test('cart quote sends versioned selection once', async () => {
  const calls: { path: string; options?: RequestInit }[] = []
  globalThis.fetch = async (url, options) => {
    const path = new URL(String(url)).pathname
    calls.push({ path, options })
    const item = { itemId: 1, version: 3, productId: 4, productName: 'A', quantity: 2 }
    return Response.json({
      items: [{ ...item, unitPrice: 10000, totalAmount: 20000 }],
      totalAmount: 25000,
    })
  }
  const api = createHttpApi('/api')
  const items = [
    { itemId: '1', version: 3 },
    { itemId: '2', version: 0 },
  ]
  const quote = await api.cart.checkout(items)
  assert.equal(quote.items[0].itemId, '1')
  assert.equal(quote.items[0].productId, '4')
  assert.deepEqual(JSON.parse(String(calls[0].options?.body)), {
    items: [
      { itemId: 1, version: 3 },
      { itemId: 2, version: 0 },
    ],
  })
  assert.equal(calls.length, 1)
})
test('creation identity survives repeated calls and reload storage, changes with input or member, clears for new checkout', () => {
  const values = new Map<string, string>()
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  })
  const input = { items: [{ itemId: '1', version: 0 }], expectedTotalAmount: 10000 }
  const first = requestIdentity('member-a', 'cart-order', input)
  assert.equal(requestIdentity('member-a', 'cart-order', input).key, first.key)
  assert.notEqual(requestIdentity('member-b', 'cart-order', input).key, first.key)
  assert.notEqual(
    requestIdentity('member-a', 'cart-order', { ...input, expectedTotalAmount: 11000 }).key,
    first.key,
  )
  const current = requestIdentity('member-a', 'cart-order', input)
  current.clear()
  assert.notEqual(requestIdentity('member-a', 'cart-order', input).key, current.key)
})

test('상품 그룹 응답은 상품·SKU·Cart 식별자와 현재 가격·수량·버전을 각각 보존한다', async () => {
  globalThis.fetch = async () =>
    Response.json([
      {
        productId: 41,
        productName: '상품 묶음',
        mainImageUrl: '/image.png',
        saleEnabled: true,
        items: [
          {
            id: 11,
            skuId: 71,
            quantity: 2,
            version: 7,
            unitPrice: 1200,
            available: 9,
            skuStatus: 'ON_SALE',
            purchasable: true,
          },
          {
            id: 12,
            skuId: 72,
            quantity: 3,
            version: 2,
            unitPrice: 2400,
            available: 0,
            skuStatus: 'SOLD_OUT',
            purchasable: false,
          },
        ],
      },
      {
        productId: 42,
        productName: null,
        mainImageUrl: null,
        saleEnabled: false,
        items: [
          {
            id: 13,
            skuId: null,
            quantity: 4,
            version: 9,
            unitPrice: null,
            available: null,
            skuStatus: null,
            purchasable: false,
          },
        ],
      },
    ])
  const items = await createHttpApi('/api').cart.list()
  assert.deepEqual(
    items.map((i) => [i.id, i.productId, i.skuId, i.quantity, i.version, i.unitPrice]),
    [
      ['11', '41', '71', 2, 7, 1200],
      ['12', '41', '72', 3, 2, 2400],
      ['13', '42', null, 4, 9, null],
    ],
  )
  assert.equal(items[0].productName, '상품 묶음')
  assert.equal(items[0].mainImageUrl, '/image.png')
  assert.equal(items[0].available, 9)
  assert.equal(items[1].purchasable, false)
  assert.equal(items[2].saleEnabled, false)
  assert.equal(
    items.slice(0, 2).reduce((sum, item) => sum + item.unitPrice! * item.quantity, 0),
    9600,
  )
})

test('그룹에서 읽은 Cart ID와 새 버전으로 수정·견적·삭제하며 상품이나 SKU ID로 대체하지 않는다', async () => {
  const calls: { path: string; options?: RequestInit }[] = []
  globalThis.fetch = async (url, options) => {
    const path = new URL(String(url)).pathname
    calls.push({ path, options })
    if (options?.method === 'DELETE') return new Response(null, { status: 204 })
    if (options?.method === 'PATCH')
      return Response.json({ id: 11, productId: 41, skuId: 71, quantity: 3, version: 8 })
    if (path.endsWith('/checkout'))
      return Response.json({
        items: [{ itemId: 11, productId: 41, version: 8, quantity: 3, unitPrice: 1200 }],
        totalAmount: 3600,
      })
    return Response.json([
      {
        productId: 41,
        productName: '서버 현재가',
        mainImageUrl: null,
        saleEnabled: true,
        items: [
          {
            id: 11,
            skuId: 71,
            quantity: 2,
            version: 7,
            unitPrice: 1200,
            available: 9,
            skuStatus: 'ON_SALE',
            purchasable: true,
          },
        ],
      },
    ])
  }
  const api = createHttpApi('/api')
  const [item] = await api.cart.list()
  const changed = await api.cart.update(item.id, 3)
  assert.equal(changed.skuId, '71')
  assert.equal(changed.version, 8)
  const selection = [{ itemId: changed.id, version: changed.version }]
  await api.cart.checkout(selection)
  await api.cart.remove(changed.id)
  assert.equal(calls[1].path, '/api/commercecore/v1/cart/items/11')
  assert.deepEqual(JSON.parse(String(calls[1].options?.body)), { quantity: 3 })
  assert.deepEqual(JSON.parse(String(calls[2].options?.body)), {
    items: [{ itemId: 11, version: 8 }],
  })
  assert.equal(calls[3].path, '/api/commercecore/v1/cart/items/11')
})
