// 대역 UI와 실제 통합 테스트를 실행 전 목록에서 구분한다. 방송은 모드로만 선택한다.
export function e2eSelection(mode: string | undefined, liveEnabled: boolean) {
  if (mode === 'prism')
    return { testMatch: ['**/prism.spec.ts'], grepInvert: liveEnabled ? undefined : /@live/ }
  if (mode === 'features')
    return {
      testMatch: ['**/features/*-ui.spec.ts', '**/features/notifications.spec.ts'],
      grepInvert: liveEnabled ? undefined : /@live/,
    }
  if (mode === 'integration')
    return {
      testMatch: ['**/kind.spec.ts', '**/features/*.spec.ts'],
      testIgnore: ['**/features/*-ui.spec.ts', '**/features/notifications.spec.ts'],
      grepInvert: liveEnabled ? undefined : /@live/,
    }
  // 실제 CommerceCore·Payment·로컬 가짜 PG를 거치는 결제 E2E. 방송은 끈 채로 실행한다.
  if (mode === 'payment')
    return { testMatch: ['**/shopping/purchase.spec.ts', '**/payment/*.spec.ts'] }
  return {
    testMatch: liveEnabled
      ? ['**/kind-shopping.spec.ts', '**/live/kind.spec.ts', '**/likes/kind.spec.ts']
      : ['**/shopping/kind-home.spec.ts', '**/kind-shopping.spec.ts'],
  }
}
