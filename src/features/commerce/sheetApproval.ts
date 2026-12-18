import type { AuthenticatedPayment, OrdersPort, OrderApproval } from '../../domain/orders'
import { saveApproval } from './sheetRecovery'
import { clearWidgetReturn } from './widgetReturn'
/** 저장한 인증 결과와 결제창 콜백을 지운다. 재결제는 새 결제창으로 한다. */
export function forgetApproval(member: string, number: string) {
  saveApproval(member, number, null)
  clearWidgetReturn(member, number)
}
const running = new Map<string, Promise<OrderApproval>>()
/**
 * 결제창에서 받은 인증 결과로 승인을 요청한다. 콜백 화면이 두 번 실행돼도 요청은 하나다.
 * 주문이 결제 대기가 아니거나 금액이 다르면 승인을 보내지 않는다. 결제창의 pgOrderId·금액은 콜백을 읽을 때 저장한 값과 대조한다.
 */
export function approveAuthenticatedPayment(api: Pick<OrdersPort, 'get' | 'approve'>, member: string, number: string, payment: AuthenticatedPayment, signal?: AbortSignal) {
  const slot = `${member}:${number}:${JSON.stringify(payment)}`
  const current = running.get(slot)
  if (current) return current
  const task = (async (): Promise<OrderApproval> => {
    saveApproval(member, number, payment)
    const latest = await api.get(number)
    if (signal?.aborted || latest.status !== 'PENDING') return { status: latest.status, declineMessage: null }
    if (latest.paymentAmount !== payment.amount) throw new Error('인증한 금액과 주문 금액이 달라요. 주문 상태를 확인해 주세요.')
    const result = await api.approve(number, payment)
    // PENDING 은 승인 거절, EXPIRED 는 기한 초과다. 어느 쪽도 인증 결과를 다시 쓰지 않는다.
    if (result.status === 'PENDING' || result.status === 'EXPIRED') forgetApproval(member, number)
    return result
  })().finally(() => { running.delete(slot) })
  running.set(slot, task)
  return task
}
