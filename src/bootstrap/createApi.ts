import { captureWidgetReturn } from '../features/commerce/widgetReturn'
import { tossWidgetAuthentication, type WidgetConfigurationResolver } from '../features/commerce/tossWidgetAuthentication'
import { authenticationDouble } from '../api/testing/paymentAuthenticationDouble'
import { mock2Authentication } from '../features/commerce/mock2Authentication'
import { createHttpApi } from '../api/http'
import { resolveTrackingEnabled } from '../analytics'
export async function bootstrap(options: { paymentWidgetConfiguration?: WidgetConfigurationResolver } = {}) {
  captureWidgetReturn()
  const api = createHttpApi(import.meta.env.VITE_API_BASE_URL ?? '/api', import.meta.env.DEV, { tracking: resolveTrackingEnabled(import.meta.env.VITE_TRACKING_ENABLED) })
  // 회원 서버가 멈추거나 느려도 공개 화면은 연다. 늦게 확인되면 화면이 로그인 상태로 바뀐다.
  // 요청을 끊지는 않는다. 서버가 이미 바꾼 토큰을 못 받으면 다음 새로고침에서 로그인이 풀린다.
  await Promise.race([api.auth.restore().catch(() => {}), new Promise(resolve => setTimeout(resolve, 3000))])
  const doubleUrl = import.meta.env.DEV ? import.meta.env.VITE_PG_AUTH_DOUBLE_URL : undefined
  const memberId = () => api.auth.getSession()?.memberId
  const toss = options.paymentWidgetConfiguration
    ? tossWidgetAuthentication({ memberId, configuration: options.paymentWidgetConfiguration })
    : doubleUrl
      ? authenticationDouble(doubleUrl)
      : undefined
  // MOCK_2는 SDK 없는 가짜 PG라 대역 여부와 상관없이 앱 안 확인 화면을 쓴다(E2E도 이 화면을 거친다).
  // 실제 청구 없이 승인되므로 운영 빌드에서는 넣지 않는다. 없으면 MOCK_2 결제창은 "결제 인증 설정이 준비되지 않았어요"로 막힌다.
  // 조건은 빌드 때 상수로 접혀 운영 번들에서 확인 화면 코드가 빠진다(함수로 감싸면 빠지지 않는다).
  const mock2 =
    import.meta.env.DEV || import.meta.env.VITE_ENABLE_MOCK2_PG === 'true'
      ? mock2Authentication(memberId)
      : undefined
  return { api, paymentAuthentication: { TOSS: toss, MOCK_2: mock2 } }
}
