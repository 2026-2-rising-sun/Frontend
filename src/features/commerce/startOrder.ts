import type { Api } from '../../domain/ports'
import type { NewOrder } from '../../domain/orders'
import { ApiError } from '../../domain/errors'
import { requestIdentity } from './checkoutRecovery'

const running = new Map<string, Promise<string>>()

/**
 * 주문을 만들고 주문번호를 돌려준다. 응답을 받지 못하면 다음 시도도 같은 키로 보내 주문이 중복되지 않게 하고,
 * 주문을 받으면 키를 지워 다음 주문은 새 키를 쓴다. 같은 품목이어도 slot(주문 경로)이 다르면 키가 다르다. 같은 화면이 두 번 실행돼도 요청은 하나다.
 */
export function startOrder(api: Api, member: string, slot: string, build: () => NewOrder | Promise<NewOrder>): Promise<string> {
  const key = `${member}:${slot}`
  const current = running.get(key)
  if (current) return current
  const task = (async () => {
    const input = await build()
    const identity = requestIdentity(member, `create-order:${slot}`, input)
    const order = await api.orders.create(input, identity.key)
    identity.clear()
    return order.orderNumber
  })().finally(() => { running.delete(key) })
  running.set(key, task)
  return task
}

const positive = (value: string | null) => {
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

/** 상품 상세의 바로 구매 주소(skuId, productVersion, quantity)를 주문 품목으로 바꾼다. */
export function directOrder(params: URLSearchParams): NewOrder {
  const skuId = positive(params.get('skuId'))
  const productVersion = positive(params.get('productVersion'))
  const quantity = positive(params.get('quantity'))
  if (!skuId || !productVersion || !quantity) throw new ApiError('VALIDATION', '주문할 상품을 확인하지 못했어요. 상품 화면에서 다시 주문해 주세요.')
  return { cartOrder: false, items: [{ skuId: String(skuId), productVersion, quantity }] }
}

/** 장바구니에서 고른 SKU 를 지금 장바구니의 수량과 상품 버전으로 주문한다. */
export async function cartOrder(api: Api, params: URLSearchParams): Promise<NewOrder> {
  const skuIds = [...new Set((params.get('skuIds') ?? '').split(',').filter(Boolean))]
  const cart = await api.cart.list()
  const items = skuIds.map(skuId => {
    const item = cart.find(row => row.skuId === skuId && row.status === 'ORDERABLE')
    if (!item?.product) throw new ApiError('CONFLICT', '장바구니가 바뀌어 주문할 수 없는 상품이 있어요. 장바구니에서 다시 선택해 주세요.')
    return { skuId, productVersion: item.product.version, quantity: item.quantity }
  })
  if (!items.length) throw new ApiError('VALIDATION', '주문할 상품을 장바구니에서 선택해 주세요.')
  return { cartOrder: true, items }
}
