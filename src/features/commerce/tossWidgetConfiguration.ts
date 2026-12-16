import { ANONYMOUS } from '@tosspayments/tosspayments-sdk'
import type { WidgetConfiguration, WidgetConfigurationResolver } from './tossWidgetAuthentication'

/** 위젯 공개키(`test_gck_`·`live_gck_`)와 고객키 형식 검사. 비회원 결제는 SDK의 ANONYMOUS 고객키를 쓴다. */
export function isValidWidgetConfiguration(config: WidgetConfiguration) {
  return (
    /^(test|live)_gck_/.test(config.clientKey) &&
    (config.customerKey === ANONYMOUS || /^[A-Za-z0-9_=.@-]{22,255}$/.test(config.customerKey))
  )
}

/** 공개키가 있으면 비회원 고객키로 토스 위젯을 쓴다. 없으면 기존처럼 인증 대역 또는 설정 미완료로 둔다. */
export function widgetConfigurationFromKey(clientKey: string | undefined): {
  paymentWidgetConfiguration?: WidgetConfigurationResolver
} {
  return clientKey
    ? { paymentWidgetConfiguration: async () => ({ clientKey, customerKey: ANONYMOUS }) }
    : {}
}
