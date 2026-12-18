import type { Banner } from '../../domain/banners'
import type { Api } from '../../domain/ports'
import type { Product } from '../../domain/types'
import { isProductCategory } from '../../domain/types'
import { loadRanking } from '../shopping/rankingProducts'
import { fetchSalePage } from '../shopping/saleProducts'

const CANDIDATES = 5

/**
 * 배너 하나가 보여 줄 수 있는 상품 후보. 배너 링크가 가리키는 주제의 기존 상품 조회 앞쪽이다(상품 ID 는 쓰지 않는다).
 * /sale 은 /sale 화면과 같은 쿠폰 할인 상품(후보를 다 찾으면 바로 멈추고, 못 찾으면 기본 최대 페이지까지), /ranking 은 랭킹, /categories/{분류}?brand= 는 그 분류·브랜드 상품, 그 밖은 신상품이다.
 */
async function candidates(api: Api, banner: Pick<Banner, 'linkUrl'>): Promise<Product[]> {
  const url = new URL(banner.linkUrl, 'http://local')
  const path = url.pathname.replace(/\/+$/, '')
  if (path === '/ranking') return loadRanking(api, undefined, CANDIDATES)
  if (path === '/sale') return (await fetchSalePage(api, 'LATEST', 0, null, Date.now(), undefined, undefined, CANDIDATES)).items.map(item => item.product)
  const slug = path.match(/^\/categories\/([^/]+)$/)?.[1]?.toUpperCase()
  const category = isProductCategory(slug) ? slug : undefined
  const brand = category ? url.searchParams.get('brand') ?? undefined : undefined
  return (await api.products.list({ status: 'SELLING', size: CANDIDATES, sort: 'LATEST', category, brand })).items
}

/**
 * 배너마다 보여 줄 대표 상품. 앞 배너가 쓴 상품은 건너뛰어 슬라이드끼리 같은 상품이 겹치지 않게 한다.
 * 조회에 실패했거나 쓸 상품이 없으면 그 배너는 null 이고, 화면은 도형 그래픽으로 대신한다.
 */
export async function loadBannerProducts(api: Api, banners: Pick<Banner, 'linkUrl'>[]): Promise<(Product | null)[]> {
  const lists = await Promise.all(banners.map(banner => candidates(api, banner).catch(() => [] as Product[])))
  const used = new Set<string>()
  return lists.map(list => {
    const product = list.find(item => !used.has(item.id)) ?? null
    if (product) used.add(product.id)
    return product
  })
}
