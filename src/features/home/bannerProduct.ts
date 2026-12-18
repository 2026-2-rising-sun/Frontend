import type { Banner } from '../../domain/banners'
import type { Api } from '../../domain/ports'
import type { Product } from '../../domain/types'
import { isProductCategory } from '../../domain/types'
import { loadRanking } from '../shopping/rankingProducts'

/**
 * 배너가 보여 줄 대표 상품. 배너 링크가 가리키는 주제의 기존 상품 조회 첫 번째다(상품 ID 는 쓰지 않는다).
 * /sale 은 세일 상품, /ranking 은 랭킹 1위, /categories/{분류}?brand= 는 그 분류·브랜드 상품, 그 밖은 신상품이다.
 * 없으면 null 이고, 화면은 도형 그래픽으로 대신한다.
 */
export async function loadBannerProduct(api: Api, banner: Pick<Banner, 'linkUrl'>): Promise<Product | null> {
  const url = new URL(banner.linkUrl, 'http://local')
  const path = url.pathname.replace(/\/+$/, '')
  const base = { status: 'SELLING', size: 1 } as const
  if (path === '/ranking') return (await loadRanking(api, undefined, 1))[0] ?? null
  if (path === '/sale') return (await api.products.list({ ...base, onSale: true })).items[0] ?? null
  const slug = path.match(/^\/categories\/([^/]+)$/)?.[1]?.toUpperCase()
  const category = isProductCategory(slug) ? slug : undefined
  const brand = category ? url.searchParams.get('brand') ?? undefined : undefined
  return (await api.products.list({ ...base, sort: 'LATEST', category, brand })).items[0] ?? null
}
