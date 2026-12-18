import { ApiError } from '../../domain/errors'
import type { SellerProductsPort } from '../../domain/ports'
import { normalizeProductRegistration, parseProductCreateResult, validateProductRegistration } from '../../domain/productRegistration'
import type { HttpClient } from './client'
import { sellerProduct, type SellerProductDto } from './mappers'

const PRODUCTS = '/catalog/v1/seller/products'
const productPath = (id: string) => `${PRODUCTS}/${encodeURIComponent(id)}`
const skuPath = (id: string, skuId: string) => `${productPath(id)}/skus/${encodeURIComponent(skuId)}`
/** JSON 은 request, 사진은 file 파트로 보낸다. */
function form(request: unknown, file?: File | null) {
  const data = new FormData()
  data.set('request', new Blob([JSON.stringify(request)], { type: 'application/json' }))
  if (file) data.set('file', file)
  return data
}

export function createSellerProducts(request: HttpClient, sellerName: () => string | undefined = () => undefined): SellerProductsPort {
  const list: SellerProductsPort['list'] = async params => {
    const value = await request<{ items: SellerProductDto[]; page: number; size: number; totalElements: number }>(PRODUCTS, { query: { page: params?.page, size: params?.size } })
    return { items: value.items.map(sellerProduct), page: value.page, size: value.size, totalCount: value.totalElements, hasNext: (value.page + 1) * value.size < value.totalElements }
  }
  return {
    list,
    // 판매자용 한 건 조회 API 가 없어 본인 상품 목록에서 찾는다.
    async get(id) {
      for (let page = 0; ; page++) {
        const result = await list({ page, size: 100 })
        const found = result.items.find(product => product.id === id)
        if (found) return found
        if (!result.hasNext) throw new ApiError('NOT_FOUND', '상품을 찾지 못했어요. 상품 목록에서 다시 확인해 주세요.')
      }
    },
    async create(input) {
      const payload = normalizeProductRegistration(input)
      const error = validateProductRegistration(payload, input.image)
      if (error) throw new ApiError('VALIDATION', error)
      if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 64) throw new ApiError('VALIDATION', '상품을 등록하지 못했어요. 다시 시도해 주세요.')
      return parseProductCreateResult(await request<unknown>(`${PRODUCTS}/registrations`, {
        method: 'POST', headers: { 'X-Idempotency-Key': input.idempotencyKey }, body: form({ ...payload, brandName: sellerName() }, input.image),
      }))
    },
    async updateBasicInfo(id, { name, description, category, image, version }) {
      await request(productPath(id), { method: 'PATCH', body: form({ version, name, description, category, brandName: sellerName() }, image) })
    },
    remove: (id, version) => request(productPath(id), { method: 'DELETE', query: { version } }),
    changePrice: (id, skuId, price) => request(`${skuPath(id, skuId)}/price`, { method: 'PUT', body: { price } }),
    adjustStock: (id, skuId, quantityDelta) => request(`${skuPath(id, skuId)}/stock-adjustments`, { method: 'POST', body: { quantityDelta } }),
  }
}
