import type { CartItem } from '../../domain/ports'

/** 판매자별 배송비. 서버 계약과 같은 값이며 화면에서는 이 상수만 쓴다. */
export const SHIPPING_FEE_PER_SELLER = 3000

// sellerId 가 없는 이전 응답은 한 판매자로 본다.
const sellerOf = (item: CartItem) => item.sellerId ?? ''

export interface CartBundle { sellerId: string; brandName: string | null; items: CartItem[] }

/** 판매자별로 묶는다. 순서는 처음 나온 판매자 기준이다. */
export function groupBySeller(items: CartItem[]): CartBundle[] {
  const bundles = new Map<string, CartBundle>()
  for (const item of items) {
    const sellerId = sellerOf(item)
    const bundle = bundles.get(sellerId) ?? { sellerId, brandName: null, items: [] }
    bundle.brandName ??= item.brandName ?? null
    bundle.items.push(item)
    bundles.set(sellerId, bundle)
  }
  return [...bundles.values()]
}

/** 선택한 상품 금액과 그 상품의 판매자 수만큼의 배송비. 안내용이며 결제 금액은 주문서의 서버 값이 기준이다. */
export function cartTotals(items: CartItem[], selected: string[]) {
  const chosen = items.filter(item => selected.includes(item.skuId))
  const productAmount = chosen.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  const shippingFee = new Set(chosen.map(sellerOf)).size * SHIPPING_FEE_PER_SELLER
  return { productAmount, shippingFee, paymentAmount: productAmount + shippingFee }
}
