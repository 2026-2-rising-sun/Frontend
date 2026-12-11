import { captureWidgetReturn } from '../features/commerce/widgetReturn'
import { tossWidgetAuthentication, type WidgetConfigurationResolver } from '../features/commerce/tossWidgetAuthentication'
import { authenticationDouble } from '../api/testing/paymentAuthenticationDouble'
import { mock2Authentication } from '../features/commerce/mock2Authentication'
import { createHttpApi } from '../api/http'
import { resolveTrackingEnabled } from '../analytics'
export async function bootstrap(options: { paymentWidgetConfiguration?: WidgetConfigurationResolver } = {}) {
  captureWidgetReturn()
  const api = createHttpApi(import.meta.env.VITE_API_BASE_URL ?? '/api', import.meta.env.DEV, { tracking: resolveTrackingEnabled(import.meta.env.VITE_TRACKING_ENABLED) })
  await api.auth.restore()
  const doubleUrl = import.meta.env.DEV ? import.meta.env.VITE_PG_AUTH_DOUBLE_URL : undefined
  const memberId = () => api.auth.getSession()?.memberId
  const toss = options.paymentWidgetConfiguration ? tossWidgetAuthentication({ memberId, configuration: options.paymentWidgetConfiguration }) : doubleUrl ? authenticationDouble(doubleUrl) : undefined
  // MOCK_2는 SDK 없는 가짜 PG라 대역 여부와 상관없이 앱 안 확인 화면을 쓴다(E2E도 이 화면을 거친다).
  return { api, paymentAuthentication: { TOSS: toss, MOCK_2: mock2Authentication(memberId) } }
}
