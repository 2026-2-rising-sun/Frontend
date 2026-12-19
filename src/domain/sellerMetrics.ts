import { shiftDate } from '../lib/format'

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

export interface Period { from: string; to: string }
export interface SalesPoint extends Period { summary: SalesSummary }

const periodDays = ({ from, to }: Period) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1

/** 바로 앞의 같은 길이 기간. 증감 비교에 쓴다. */
export const previousPeriod = (period: Period): Period => ({ from: shiftDate(period.from, -periodDays(period)), to: shiftDate(period.from, -1) })

/**
 * 추이 그래프의 구간. 날짜별 매출 API가 없어 구간마다 요약을 한 번씩 부르므로, 기간이 길면 3일·7일씩 묶어 14번을 넘지 않게 한다.
 * 마지막 구간이 종료일에 맞도록 뒤에서부터 나누고, 남는 날은 첫 구간에 둔다.
 */
export function trendPeriods(period: Period): Period[] {
  const days = periodDays(period)
  const size = days <= 14 ? 1 : days <= 42 ? 3 : 7
  const result: Period[] = []
  for (let to = period.to; to >= period.from; to = shiftDate(to, -size)) {
    const from = shiftDate(to, 1 - size)
    result.unshift({ from: from < period.from ? period.from : from, to })
  }
  return result
}

/** 이전 값 대비 증감률(%). 이전 값이 0 이하면 비율을 낼 수 없어 null 이다. */
export const changeRate = (current: number, previous: number) => previous > 0 ? Math.round((current - previous) / previous * 1000) / 10 : null

export interface ProductSales { productId: string; productName: string; salesAmount: number }

/** 옵션별 순위를 상품별 매출로 합쳐 큰 순서로 돌려준다. */
export function productSales(skus: SkuRanking[]): ProductSales[] {
  const products = new Map<string, ProductSales>()
  for (const { productId, productName, salesAmount } of skus) {
    const found = products.get(productId)
    if (found) found.salesAmount += salesAmount
    else products.set(productId, { productId, productName, salesAmount })
  }
  return [...products.values()].sort((a, b) => b.salesAmount - a.salesAmount)
}

/** 세로축 눈금. 최댓값을 덮는 1·2·2.5·5 단위 눈금을 0부터 돌려준다. */
export function axisTicks(max: number): number[] {
  if (max <= 0) return [0, 1]
  const base = 10 ** Math.floor(Math.log10(max / 4))
  const step = [1, 2, 2.5, 5, 10].map(n => n * base).find(n => n * 4 >= max)!
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step)
}
