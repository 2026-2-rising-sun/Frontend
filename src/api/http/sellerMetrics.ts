import type { SellerMetricsPort, SkuRanking } from '../../domain/sellerMetrics'
import type { HttpClient } from './client'
type SkuRankingDto = Omit<SkuRanking, 'skuId' | 'productId'> & { skuId: number; productId: number }
export function createSellerMetrics(request: HttpClient): SellerMetricsPort {
  return {
    salesSummary: (from, to) => request('/analytics/v1/seller/sales-summary', { query: { from, to } }),
    skuRankings: async (from, to) => (await request<SkuRankingDto[]>('/analytics/v1/seller/sku-rankings', { query: { from, to } })).map(dto => ({ ...dto, skuId: String(dto.skuId), productId: String(dto.productId) })),
    couponPerformance: (from, to) => request('/analytics/v1/seller/coupon-performance', { query: { from, to } }),
  }
}
