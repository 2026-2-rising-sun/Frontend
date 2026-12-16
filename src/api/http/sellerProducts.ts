import type { SellerProductsPort } from '../../domain/ports'
import type { ProductBasicInput } from '../../domain/types'
import { ApiError } from '../../domain/errors'
import {
  normalizeProductRegistration,
  parseProductCreateResult,
  validateProductRegistration,
} from '../../domain/productRegistration'
import type { HttpClient } from './client'
import { sellerProduct, page, type ProductDto, type PageDto } from './mappers'

export function createSellerProducts(request: HttpClient): SellerProductsPort {
  const get = async (id: string) => {
    // 판매자 본인 상품 확인 후에만 조회한 판매 ID를 사용한다.
    const dto = await request<ProductDto>(
      `/commercecore/v1/seller/products/${encodeURIComponent(id)}`,
    )
    if (dto.salesStatus === 'NOT_REGISTERED' || dto.salesStatus === 'UNKNOWN')
      return sellerProduct(dto)
    try {
      const sale = await request<{
        productId: number
        salesId: number
        unitPrice: number
        salesStatus: string
      }>('/commercecore/v1/orders/checkout', { query: { productId: id, quantity: 1 } })
      if (String(sale.productId) !== id || !Number.isSafeInteger(sale.salesId) || sale.salesId <= 0)
        return sellerProduct({ ...dto, salesStatus: 'UNKNOWN' })
      const stock = await request<{ available: number; reserved: number }>(
        `/commercecore/v1/sales/${sale.salesId}/stock`,
      )
      return {
        ...sellerProduct(
          {
            ...dto,
            price: sale.unitPrice,
            available: stock.available,
            salesStatus: sale.salesStatus,
          },
          String(sale.salesId),
        ),
        reservedStock: stock.reserved,
      }
    } catch {
      // 판매정보 장애에도 기본정보 편집은 유지한다.
      return sellerProduct({ ...dto, salesStatus: 'UNKNOWN' })
    }
  }
  const body = async ({ name, description, image }: ProductBasicInput) => {
    let mainImageId: number | undefined
    if (image) {
      const data = new FormData()
      data.set('file', image)
      mainImageId = (
        await request<{ imageId: number }>('/commercecore/v1/seller/product-images', {
          method: 'POST',
          body: data,
        })
      ).imageId
    }
    return { name, description, ...(mainImageId === undefined ? {} : { mainImageId }) }
  }
  const mutateSale = async (id: string, field: string, input: unknown) => {
    const product = await get(id)
    if (!product.salesId || product.status === 'UNKNOWN')
      throw new ApiError(
        'INVALID_STATE',
        '판매정보를 확인하지 못했어요. 다시 조회한 뒤 변경해 주세요.',
      )
    await request(`/commercecore/v1/sales/${encodeURIComponent(product.salesId)}/${field}`, {
      method: 'PATCH',
      body: input,
    })
    return get(id)
  }
  return {
    async list(params) {
      const value = await request<PageDto<ProductDto>>('/commercecore/v1/seller/products', {
        query: {
          page: params?.page,
          size: params?.size,
          status: params?.status
            ? {
                ALL: undefined,
                DRAFT: 'NOT_REGISTERED',
                READY: 'READY',
                SELLING: 'ON_SALE',
                SOLD_OUT: 'SOLD_OUT',
                HIDDEN: 'PRIVATE',
              }[params.status]
            : undefined,
        },
      })
      const result = page(value, (p) => sellerProduct(p))
      return result
    },
    get,
    async create(input) {
      const payload = normalizeProductRegistration(input)
      const error = validateProductRegistration(payload, input.image)
      if (error) throw new ApiError('VALIDATION', error)
      if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 64)
        throw new ApiError('VALIDATION', '등록 요청 키를 확인해 주세요.')
      const data = new FormData()
      data.set('file', input.image)
      data.set('request', new Blob([JSON.stringify(payload)], { type: 'application/json' }))
      const result = await request<unknown>('/commercecore/v1/seller/products/registrations', {
        method: 'POST',
        headers: { 'X-Idempotency-Key': input.idempotencyKey },
        body: data,
      })
      return parseProductCreateResult(result)
    },
    async updateBasicInfo(id, input) {
      await request(`/commercecore/v1/seller/products/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { ...(await body(input)), version: input.version },
      })
      return get(id)
    },
    async setSaleInfo(id, input) {
      const product = await get(id)
      if (product.status !== 'DRAFT')
        throw new ApiError(
          'INVALID_STATE',
          '최신 판매정보를 다시 확인한 뒤 판매 설정을 변경해 주세요.',
        )
      await request('/commercecore/v1/sales', {
        method: 'POST',
        body: { productId: Number(id), price: input.price, initialStock: input.stock },
      })
      return get(id)
    },
    changePrice: (id, price) => mutateSale(id, 'price', { price }),
    adjustStock: (id, delta) => mutateSale(id, 'stock', { delta }),
    changeSaleStatus: (id, action) =>
      mutateSale(id, 'status', { status: action === 'HIDE' ? 'PRIVATE' : 'ON_SALE' }),
  }
}
