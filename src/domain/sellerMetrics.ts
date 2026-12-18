/** 한 번에 조회할 수 있는 기간(일). 서버도 같은 값으로 막는다. */
export const PERIOD_MAX_DAYS = 92
export interface SalesSummary { orderCount: number; quantity: number; salesAmount: number; refundAmount: number; netSalesAmount: number }
export interface SkuRanking { skuId: string; productId: string; productName: string; optionName: string; quantity: number; salesAmount: number; refundAmount: number }
export interface CouponPerformance { couponId: string; name: string; issuedCount: number; usedCount: number; orderCount: number; discountAmount: number; salesAmount: number }
/** 판매자 본인 상품의 지표. from, to 는 한국 날짜(YYYY-MM-DD)이고 둘 다 포함한다. */
export interface SellerMetricsPort {
  salesSummary(from: string, to: string): Promise<SalesSummary>
  skuRankings(from: string, to: string): Promise<SkuRanking[]>
  couponPerformance(from: string, to: string): Promise<CouponPerformance[]>
}
