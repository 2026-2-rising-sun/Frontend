import type { ProductCategory } from '../../domain/types'

/** 샘플 판매자. 브랜드명 = 판매자명이다. 순서가 홈 "브랜드 TOP10" 순서다. */
export const BRANDS: { name: string; category: ProductCategory }[] = [
  { name: '소담결', category: 'BEAUTY' },
  { name: '블러썸노트', category: 'BEAUTY' },
  { name: '그린팜키친', category: 'FOOD' },
  { name: '로스트앤리프', category: 'FOOD' },
  { name: '모노하우스', category: 'LIVING' },
  { name: '단정한하루', category: 'LIVING' },
  { name: '볼트원', category: 'DIGITAL' },
  { name: '아틀리에 누아', category: 'FASHION' },
  { name: '몽글키즈', category: 'KIDS' },
  { name: '오브제 스튜디오', category: 'ETC' },
]

export const CATEGORY_BRANDS = BRANDS.reduce<Record<ProductCategory, string[]>>(
  (result, brand) => { result[brand.category].push(brand.name); return result },
  { FASHION: [], BEAUTY: [], FOOD: [], LIVING: [], DIGITAL: [], KIDS: [], ETC: [] },
)
