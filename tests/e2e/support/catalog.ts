import { expect, type APIRequestContext } from '@playwright/test'

// 원본 등록/판매 API의 성공과 Catalog 사본 반영은 별도 단계다. 재고 스냅샷이 기본 60초 배치로 나가므로 한 주기보다 길게 기다린다.
export async function waitForCatalogProduct(
  request: APIRequestContext,
  productId: string | number,
  salesStatus = 'ON_SALE',
) {
  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/catalog/v1/products/${productId}`)
        if (!response.ok()) return false
        const product = (await response.json()).data
        return (
          String(product.productId) === String(productId) && product.salesStatus === salesStatus
        )
      },
      { timeout: 90000, message: '상품·판매 사본의 Catalog 공개 반영' },
    )
    .toBe(true)
}
