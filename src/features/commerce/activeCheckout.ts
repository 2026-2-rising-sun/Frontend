import type { Api } from '../../domain/ports'
/** 진행 중 주문서가 있으면 그 주문서 경로를 돌려준다. */
export async function activeCheckout(api: Api): Promise<string | null> {
  const sheet = await api.orderSheets.active()
  return sheet ? `/order-sheets/${encodeURIComponent(sheet.order.orderNumber)}` : null
}
