import type { PaymentAuthentication } from '../../domain/orderSheets'
import { beginWidgetReturn } from './widgetReturn'
import styles from './TossWidgetDialog.module.css'
/** 2차 PG MOCK_2(가짜 PG, SDK 없음)의 결제창. 결제를 누르면 토스 위젯과 같은 payment-return 콜백으로 이동해 Core 승인을 거친다. */
export function mock2Authentication(memberId: () => string | undefined): PaymentAuthentication {
  return {
    async authenticate(input) {
      const member = memberId()
      if (!member) throw new Error('로그인 상태를 확인해 주세요.')
      if (input.signal?.aborted) return null
      const dialog = document.createElement('dialog')
      dialog.className = styles.dialog
      dialog.setAttribute('aria-label', '테스트 결제사 결제')
      const title = document.createElement('h2')
      title.textContent = '테스트 결제사(MOCK_2) — 실제 결제 아님'
      const body = document.createElement('p')
      body.textContent = `주문 ${input.orderNumber} · ${input.amount.toLocaleString('ko-KR')}원`
      const actions = document.createElement('div')
      actions.className = styles.actions
      const pay = document.createElement('button')
      pay.type = 'button'
      pay.textContent = '결제'
      const close = document.createElement('button')
      close.type = 'button'
      close.textContent = '취소'
      actions.append(pay, close)
      dialog.append(title, body, actions)
      document.body.append(dialog)
      dialog.showModal()
      return new Promise((resolve) => {
        const cancel = () => {
          input.signal?.removeEventListener('abort', cancel)
          dialog.remove()
          resolve(null)
        }
        input.signal?.addEventListener('abort', cancel, { once: true })
        close.onclick = cancel
        dialog.oncancel = (event) => {
          event.preventDefault()
          if (!pay.disabled) cancel()
        }
        pay.onclick = () => {
          pay.disabled = true
          close.disabled = true
          const { successUrl } = beginWidgetReturn(
            {
              memberId: member,
              orderNumber: input.orderNumber,
              pgOrderId: input.pgOrderId,
              amount: input.amount,
            },
            window.location.origin,
          )
          const url = new URL(successUrl)
          url.searchParams.set('paymentKey', `mock2-${crypto.randomUUID()}`)
          url.searchParams.set('orderId', input.pgOrderId)
          url.searchParams.set('amount', String(input.amount))
          // 토스 Redirect와 같이 페이지를 떠난다. 이 Promise는 끝나지 않는다.
          window.location.assign(url.href)
        }
      })
    },
  }
}
