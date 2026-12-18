import type { ProductSort } from '../../domain/types'

/** 상품 목록의 정렬과 필터. 주소(?sort=&min=&max=&brand=&sale=1&today=1&keyword=)에 담아 새로고침, 뒤로가기에도 유지한다. */
export interface ProductFilter { sort: ProductSort; minPrice?: number; maxPrice?: number; brand?: string; onSale?: boolean; today?: boolean; keyword?: string }

export const SORT_OPTIONS: { value: ProductSort; label: string; description?: string }[] = [
  { value: 'RANKING', label: '랭킹순', description: '최근 7일 동안 많이 본 순서' },
  { value: 'LATEST', label: '신상품순' },
  { value: 'PRICE_ASC', label: '낮은 가격순' },
  { value: 'PRICE_DESC', label: '높은 가격순' },
]

/** 가격 범위 미리 정한 값. 양 끝을 포함한다. */
export const PRICE_RANGES: { label: string; min?: number; max?: number }[] = [
  { label: '1만원 이하', max: 10000 },
  { label: '1만원 ~ 2만원', min: 10000, max: 20000 },
  { label: '2만원 ~ 3만원', min: 20000, max: 30000 },
  { label: '3만원 ~ 4만원', min: 30000, max: 40000 },
  { label: '4만원 ~ 8만원', min: 40000, max: 80000 },
  { label: '8만원 이상', min: 80000 },
]

const price = (value: string | null) => {
  const n = Number(value)
  return value && Number.isInteger(n) && n >= 0 ? n : undefined
}

export function readFilter(params: URLSearchParams): ProductFilter {
  const sort = SORT_OPTIONS.find(option => option.value === params.get('sort'))?.value ?? 'RANKING'
  return {
    sort, minPrice: price(params.get('min')), maxPrice: price(params.get('max')),
    brand: params.get('brand') || undefined, onSale: params.get('sale') === '1', today: params.get('today') === '1', keyword: params.get('keyword')?.trim() || undefined,
  }
}

/** 기존 주소 값은 두고 정렬, 필터 값만 바꾼다. 기본값(랭킹순, 필터 없음)은 주소에서 뺀다. */
export function writeFilter(params: URLSearchParams, filter: ProductFilter) {
  const next = new URLSearchParams(params)
  const set = (key: string, value: string | undefined) => { if (value) next.set(key, value); else next.delete(key) }
  set('sort', filter.sort === 'RANKING' ? undefined : filter.sort)
  set('min', filter.minPrice === undefined ? undefined : String(filter.minPrice))
  set('max', filter.maxPrice === undefined ? undefined : String(filter.maxPrice))
  set('brand', filter.brand)
  set('sale', filter.onSale ? '1' : undefined)
  set('today', filter.today ? '1' : undefined)
  set('keyword', filter.keyword?.trim())
  return next
}

/** 정렬 말고 걸려 있는 필터가 있나 */
export const hasFilter = (f: ProductFilter) => [f.minPrice, f.maxPrice, f.brand, f.onSale || undefined, f.today || undefined, f.keyword].some(v => v !== undefined)
