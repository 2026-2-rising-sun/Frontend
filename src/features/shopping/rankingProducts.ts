import type { Api } from '../../domain/ports'
import type { Product, ProductCategory } from '../../domain/types'

export const RANK_SIZE = 20

/** 랭킹 상품. 최근 7일 상세 조회수가 많은 순서이고 서버가 1시간마다 다시 계산한다. */
export async function loadRanking(api: Api, category?: ProductCategory, size = RANK_SIZE): Promise<Product[]> {
  return (await api.products.list({ status: 'SELLING', sort: 'RANKING', size, category })).items
}
