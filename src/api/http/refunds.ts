import type {
  Refund,
  RefundsPort,
  RefundTarget,
  RefundSummary,
  RefundableTarget,
} from '../../domain/refunds'
import { ApiError } from '../../domain/errors'
import type { HttpClient } from './client'

type TargetDto = Omit<RefundTarget, 'cartItemId' | 'orderId' | 'productId'> & {
  cartItemId: number | null
  orderId: number
  productId: number
}
export type RefundSummaryDto = Omit<RefundSummary, 'id' | 'targets'> & {
  id: number
  targets: TargetDto[]
}
export type RefundDto = RefundSummaryDto & { paymentGroupNumber: string }
const mapRefundSummary = (dto: RefundSummaryDto): RefundSummary => ({
  ...dto,
  id: String(dto.id),
  targets: dto.targets.map((target) => ({
    ...target,
    cartItemId: target.cartItemId === null ? null : String(target.cartItemId),
    orderId: String(target.orderId),
    productId: String(target.productId),
  })),
})
const mapRefund = (dto: RefundDto): Refund => ({
  ...mapRefundSummary(dto),
  paymentGroupNumber: dto.paymentGroupNumber,
})

export function createRefunds(request: HttpClient): RefundsPort {
  const path = (number: string) =>
    `/commercecore/v1/payment-groups/${encodeURIComponent(number)}/refunds`
  const list = async (number: string) => (await request<RefundDto[]>(path(number))).map(mapRefund)
  return {
    list,
    targets: async (number) =>
      (
        await request<
          (Omit<RefundableTarget, 'orderId' | 'cartItemId'> & {
            orderId: number
            cartItemId: number | null
          })[]
        >(`/commercecore/v1/payment-groups/${encodeURIComponent(number)}/refundable-targets`)
      ).map((target) => ({
        ...target,
        orderId: String(target.orderId),
        cartItemId: target.cartItemId === null ? null : String(target.cartItemId),
      })),
    async requestItems(number, items, key) {
      const valid = (value: string) =>
        /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))
      const invalidSelection = () =>
        new ApiError('VALIDATION', '환불할 상품과 수량을 선택해 주세요.')
      // 길이를 먼저 본 뒤 항목을 검사한다(원래 || 순서 유지).
      if (!items.length || items.length > 100) throw invalidSelection()
      const hasDuplicate = new Set(items.map((item) => item.orderId)).size !== items.length
      const hasInvalidItem = items.some(
        (item) => !valid(item.orderId) || !Number.isSafeInteger(item.quantity) || item.quantity < 1,
      )
      if (hasDuplicate || hasInvalidItem) throw invalidSelection()
      return mapRefund(
        await request<RefundDto>(path(number), {
          method: 'POST',
          headers: { 'Idempotency-Key': key },
          body: {
            items: items.map((item) => ({
              orderId: Number(item.orderId),
              quantity: item.quantity,
            })),
          },
        }),
      )
    },
    get: async (number, id) =>
      mapRefund(await request<RefundDto>(`${path(number)}/${encodeURIComponent(id)}`)),
    listSeller: async (params) =>
      (
        await request<RefundSummaryDto[]>('/commercecore/v1/seller/refunds', {
          query: { page: params?.page ?? 0, size: params?.size ?? 20 },
        })
      ).map(mapRefundSummary),
    getSeller: async (id) =>
      mapRefundSummary(
        await request<RefundSummaryDto>(
          `/commercecore/v1/seller/refunds/${encodeURIComponent(id)}`,
        ),
      ),
  }
}
