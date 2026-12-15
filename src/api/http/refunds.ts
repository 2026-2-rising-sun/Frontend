import type { Refund, RefundsPort, RefundTarget, RefundSummary, RefundableTarget } from '../../domain/refunds'
import type { HttpClient } from './client'

type TargetDto = Omit<RefundTarget, 'cartItemId' | 'orderId' | 'productId'> & {
  cartItemId: number | null; orderId: number; productId: number
}
export type RefundSummaryDto = Omit<RefundSummary, 'id' | 'targets'> & { id: number; targets: TargetDto[] }
export type RefundDto = RefundSummaryDto & { paymentGroupNumber: string }
const mapRefundSummary = (dto: RefundSummaryDto): RefundSummary => ({
  ...dto, id: String(dto.id), targets: dto.targets.map((target) => ({
    ...target, cartItemId: target.cartItemId === null ? null : String(target.cartItemId),
    orderId: String(target.orderId), productId: String(target.productId),
  })),
})
const mapRefund = (dto: RefundDto): Refund => ({ ...mapRefundSummary(dto), paymentGroupNumber: dto.paymentGroupNumber })

export function createRefunds(request: HttpClient): RefundsPort {
  const path = (number: string) => `/commercecore/v1/payment-groups/${encodeURIComponent(number)}/refunds`
  const list = async (number: string) => (await request<RefundDto[]>(path(number))).map(mapRefund)
  return {
    list,
    targets: async (number) => (await request<(Omit<RefundableTarget, 'orderId' | 'cartItemId'> & { orderId: number; cartItemId: number | null })[]>(`/commercecore/v1/payment-groups/${encodeURIComponent(number)}/refundable-targets`)).map(target => ({ ...target, orderId: String(target.orderId), cartItemId: target.cartItemId === null ? null : String(target.cartItemId) })),
    get: async (number, id) => mapRefund(await request<RefundDto>(`${path(number)}/${encodeURIComponent(id)}`)),
    listSeller: async (params) => (await request<RefundSummaryDto[]>('/commercecore/v1/seller/refunds', {
      query: { page: params?.page ?? 0, size: params?.size ?? 20 },
    })).map(mapRefundSummary),
    getSeller: async (id) => mapRefundSummary(await request<RefundSummaryDto>(`/commercecore/v1/seller/refunds/${encodeURIComponent(id)}`)),
  }
}
