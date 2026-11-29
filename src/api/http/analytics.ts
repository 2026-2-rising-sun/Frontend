import type { AnalyticsBroadcast, AnalyticsOverview, BroadcastAnalytics, BroadcastReport, Insights, ProductPerformance, SellerAnalyticsPort } from '../../domain/analytics'
import type { HttpClient } from './client'

type Id<T, K extends keyof T> = Omit<T, K> & Record<K, number | string>
type RowDto = Id<Omit<AnalyticsBroadcast, 'thumbnailUrl'>, 'broadcastId'> & { thumbnailId: number | string | null }
type ReportDto = Id<BroadcastReport, 'broadcastId'>
type OverviewDto = Omit<AnalyticsOverview, 'latest' | 'previous' | 'items'> & { latest: ReportDto | null; previous: ReportDto | null; items: RowDto[] }
type DetailDto = Omit<BroadcastAnalytics, 'broadcast' | 'products'> & { broadcast: Id<BroadcastAnalytics['broadcast'], 'broadcastId'>; products: Id<ProductPerformance, 'productId'>[] }
type InsightsDto = Omit<Insights, 'filters'> & { filters: { broadcasts: { broadcastId: number | string; title: string }[]; products: { productId: number | string; name: string }[] } }

export function createSellerAnalytics(request: HttpClient, baseUrl: string): SellerAnalyticsPort {
  const path = '/live/v1/seller/analytics'
  const thumbnail = (id: number | string | null) => (id === null ? null : `${baseUrl.replace(/\/$/, '')}/live/v1/broadcast-thumbnails/${encodeURIComponent(id)}`)
  const report = (dto: ReportDto | null): BroadcastReport | null => (dto ? { ...dto, broadcastId: String(dto.broadcastId) } : null)
  return {
    async overview(params) {
      const dto = await request<OverviewDto>(`${path}/broadcasts`, { query: { query: params?.query, page: params?.page, size: params?.size } })
      return {
        ...dto,
        latest: report(dto.latest),
        previous: report(dto.previous),
        items: dto.items.map(({ thumbnailId, ...row }) => ({ ...row, broadcastId: String(row.broadcastId), thumbnailUrl: thumbnail(thumbnailId) })),
      }
    },
    async broadcast(id) {
      const dto = await request<DetailDto>(`${path}/broadcasts/${encodeURIComponent(id)}`)
      return {
        ...dto,
        broadcast: { ...dto.broadcast, broadcastId: String(dto.broadcast.broadcastId) },
        products: dto.products.map(item => ({ ...item, productId: String(item.productId) })),
      }
    },
    async insights(query) {
      const dto = await request<InsightsDto>(`${path}/insights`, { query: { ...query } })
      return {
        ...dto,
        filters: {
          broadcasts: dto.filters.broadcasts.map(item => ({ ...item, broadcastId: String(item.broadcastId) })),
          products: dto.filters.products.map(item => ({ ...item, productId: String(item.productId) })),
        },
      }
    },
  }
}
