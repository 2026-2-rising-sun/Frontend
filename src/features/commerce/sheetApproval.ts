import { isApiError } from '../../domain/errors'
import {
  isDeclinedSheet,
  type AuthenticatedPayment,
  type OrderSheetsPort,
  type SheetPayment,
} from '../../domain/orderSheets'
import { requestIdentity } from './checkoutRecovery'
import { savedApproval, saveApproval } from './sheetRecovery'
import { clearWidgetReturn } from './widgetReturn'
/** 저장한 인증 결과·승인 요청키·위젯 콜백을 지운다. 재결제는 새 결제창과 새 요청키로 한다. */
export function forgetApproval(member: string, number: string) {
  const saved = savedApproval(member, number)
  if (saved) requestIdentity(member, `sheet-approval:${number}`, saved).clear()
  saveApproval(member, number, null)
  clearWidgetReturn(member, number)
}
const running = new Map<string, Promise<SheetPayment>>()
/** 인증 콜백의 중복 마운트도 같은 원문·키를 사용한다. 서버 상태 확인 전 승인을 재전송하지 않는다. */
export function approveAuthenticatedPayment(
  api: OrderSheetsPort,
  member: string,
  number: string,
  payment: AuthenticatedPayment,
  signal?: AbortSignal,
) {
  const slot = `${member}:${number}:${JSON.stringify(payment)}`
  const current = running.get(slot)
  if (current) return current
  const task = (async () => {
    saveApproval(member, number, payment)
    const latest = await api.get(number)
    if (signal?.aborted || latest.payment.orderStatus !== 'PENDING') return latest.payment
    if (latest.payment.pgOrderId !== payment.pgOrderId || latest.payment.amount !== payment.amount)
      throw new Error('저장된 인증의 결제창이 변경되었어요. 주문 상태를 확인해 주세요.')
    const result = await api
      .approve(number, payment, requestIdentity(member, `sheet-approval:${number}`, payment).key)
      .catch((cause: unknown) => {
        // 같은 키의 다른 원문·이미 닫힌 시도. 결과는 주문 재조회로 확인한다.
        const isConflict = isApiError(cause) && cause.code === 'CONFLICT'
        if (isConflict) throw new Error('이미 처리된 결제 요청이에요. 주문 상태를 다시 확인할게요.')
        throw cause
      })
    if (isDeclinedSheet(result)) forgetApproval(member, number)
    return result
  })().finally(() => {
    running.delete(slot)
  })
  running.set(slot, task)
  return task
}
