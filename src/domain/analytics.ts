/** 판매자 방송통계 계약. 매출은 로그인한 판매자 본인 상품만, 시청 지표는 방송 전체 값이다. */

export interface Metrics {
  enterCount: number
  viewerCount: number
  likeCount: number
  chatCount: number
  avgWatchSeconds: number
  alertCount: number
  shareCount: number
  attributedAmount: number
  attributedOrders: number
  attributedQuantity: number
  productAmount: number
  productOrders: number
  productQuantity: number
}

export type AnalyticsStatus = 'LIVE' | 'ENDED'

export interface BroadcastReport { broadcastId: string; title: string; startedAt: string; endedAt: string | null; metrics: Metrics }

export interface AnalyticsBroadcast {
  broadcastId: string
  title: string
  status: AnalyticsStatus
  startedAt: string
  endedAt: string | null
  enterCount: number
  thumbnailUrl: string | null
}

export interface AnalyticsOverview {
  /** 검색어와 무관한 가장 최근 종료 방송과 그 직전 종료 방송 */
  latest: BroadcastReport | null
  previous: BroadcastReport | null
  items: AnalyticsBroadcast[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}

export interface ProductPerformance {
  productId: string
  name: string
  attributedAmount: number
  attributedOrders: number
  attributedQuantity: number
  productAmount: number
  productOrders: number
  productQuantity: number
  impressions: number
  detailClicks: number
  buyClicks: number
}

export interface RetentionPoint { minute: number; viewers: number }

export interface BroadcastAnalytics {
  broadcast: { broadcastId: string; title: string; status: AnalyticsStatus; startedAt: string; endedAt: string | null }
  metrics: Metrics
  products: ProductPerformance[]
  retention: RetentionPoint[]
}

export type ViewerSegment = 'ALL' | 'MEMBER' | 'GUEST'
export type InsightGroupBy = 'BROADCAST' | 'PRODUCT' | 'WEEKDAY' | 'HOUR'
export type FunnelStage = 'ENTER' | 'IMPRESSION' | 'DETAIL_CLICK' | 'BUY_CLICK' | 'PURCHASE'
export type EngagementSegment = 'CHAT' | 'LIKE_ONLY' | 'NONE'

export interface InsightQuery {
  /** yyyy-MM-dd (KST, 방송 시작일 기준, 양끝 포함). 생략하면 서버 기본 30일 */
  from?: string
  to?: string
  broadcastId?: string
  productId?: string
  viewer: ViewerSegment
  groupBy: InsightGroupBy
}

export interface InsightGroup { key: string; label: string; viewers: number; impressions: number; clicks: number; buyers: number; orders: number; amount: number }

export interface Insights {
  from: string
  to: string
  filters: { broadcasts: { broadcastId: string; title: string }[]; products: { productId: string; name: string }[] }
  funnel: { stage: FunnelStage; viewers: number }[]
  groups: InsightGroup[]
  relations: {
    watchTime: { bucket: string; viewers: number; buyers: number; conversionPct: number }[]
    engagement: { segment: EngagementSegment; viewers: number; buyers: number; conversionPct: number }[]
    coupon: { used: boolean; orders: number; amount: number; avgAmount: number }[]
  }
}

export interface SellerAnalyticsPort {
  overview(params?: { query?: string; page?: number; size?: number }): Promise<AnalyticsOverview>
  broadcast(id: string): Promise<BroadcastAnalytics>
  insights(query: InsightQuery): Promise<Insights>
}
