import { randomUUID } from 'node:crypto'
import { expect, type APIRequestContext } from '@playwright/test'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1cAAAAASUVORK5CYII=',
  'base64',
)

// 새 주문서는 SKU로 주문하므로 SKU를 만드는 통합 등록 API로 판매 중 상품을 만든다. 옛 /sales 등록 상품은 주문서가 거부한다.
export async function registerProduct(
  request: APIRequestContext,
  seller: Record<string, string>,
  name: string,
  price: number,
  initialStock: number,
) {
  const created = await request.post('/api/commercecore/v1/seller/products/registrations', {
    headers: { ...seller, 'X-Idempotency-Key': randomUUID() },
    multipart: {
      file: { name: 'fixture.png', mimeType: 'image/png', buffer: png },
      request: {
        name: 'request.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({
            name,
            description: '통합 E2E 전용 상품',
            skus: [{ optionLabel: '기본', price, initialStock }],
          }),
        ),
      },
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const productId = Number((await created.json()).data.productId)
  const quote = await request.get(
    `/api/commercecore/v1/orders/checkout?productId=${productId}&quantity=1`,
    { headers: seller },
  )
  expect(quote.ok(), await quote.text()).toBeTruthy()
  return { productId, salesId: (await quote.json()).salesId as number }
}
