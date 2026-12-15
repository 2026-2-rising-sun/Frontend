import type { Api } from '../../domain/ports'
/** 새 주문서가 없다는 응답을 받은 뒤에도 기존 진행 중 결제를 별도로 확인한다. */
export async function activeCheckout(api: Api): Promise<string | null> {
  const sheet = await api.orderSheets.active()
  if (sheet) return `/order-sheets/${encodeURIComponent(sheet.order.orderNumber)}`
  const legacy = await api.paymentGroups.active()
  return legacy ? `/payment-groups/${encodeURIComponent(legacy.groupNumber)}` : null
}
/** 새 주문서로 만든 주문도 옛 주문·결제 묶음 조회에 주문서 번호로 나온다. 진행 중 주문서가 그 번호면 주문서 경로를 돌려준다. */
export const sheetPathFor = (
  active: string | null | undefined,
  groupNumber: string | null | undefined,
) =>
  groupNumber && active === `/order-sheets/${encodeURIComponent(groupNumber)}` ? active : null
