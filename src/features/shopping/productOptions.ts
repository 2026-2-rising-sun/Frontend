import { optionTypeLabel, type ProductSku } from '../../domain/types'

export interface OptionGroup { type: string; name: string; values: { value: string; extraPrice: number | null }[] }

/** SKU 목록에서 옵션 종류별 선택지를 만든다. 추가 금액은 종류가 하나일 때만 값마다 정해지고, 여러 종류면 조합마다 달라 null 이다. */
export function optionGroups(skus: ProductSku[], basePrice: number): OptionGroup[] {
  const types = [...new Set(skus.flatMap(sku => sku.options.map(option => option.type)))]
  return types.map(type => {
    const values = new Map<string, number | null>()
    for (const sku of skus) {
      const option = sku.options.find(option => option.type === type)
      if (option && !values.has(option.value)) values.set(option.value, types.length === 1 ? sku.price - basePrice : null)
    }
    return { type, name: optionTypeLabel(type), values: [...values].map(([value, extraPrice]) => ({ value, extraPrice })) }
  })
}

/** 고른 값(종류 → 값)과 옵션이 정확히 같은 SKU. 옵션이 없는 상품은 하나뿐인 SKU 다. 없는 조합이면 undefined. */
export const findSku = (skus: ProductSku[], chosen: Record<string, string>) =>
  skus.find(sku => sku.options.length === Object.values(chosen).filter(Boolean).length && sku.options.every(option => chosen[option.type] === option.value))
