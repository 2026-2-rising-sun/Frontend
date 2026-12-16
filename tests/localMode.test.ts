import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveLiveEnabled } from '../src/app/liveMode'
import { localLiveEnabled } from '../scripts/runtime-mode'
import { managedBy, shouldSuspendLive } from '../scripts/kind-live'
import { e2eSelection } from '../scripts/e2e-selection'
import config from '../playwright.config'
import uiConfig from '../playwright.ui.config'

test('방송 미설정은 개발에서 끄고 배포에서 켜며 명시값이 기본값보다 우선한다', () => {
  assert.equal(resolveLiveEnabled(undefined), false)
  assert.equal(resolveLiveEnabled(undefined, true), true)
  assert.equal(resolveLiveEnabled('true'), true)
  assert.equal(resolveLiveEnabled('false', true), false)
})

test('Node 실행도 Vite의 env.local·개발 모드·쉘 우선순위로 방송 설정을 읽는다', () => {
  const root = mkdtempSync(join(tmpdir(), 'shoppinglive-mode-'))
  const previous = process.env.VITE_LIVE_ENABLED
  delete process.env.VITE_LIVE_ENABLED
  try {
    assert.equal(localLiveEnabled(root), false)
    writeFileSync(join(root, '.env'), 'VITE_LIVE_ENABLED=false\n')
    writeFileSync(join(root, '.env.local'), 'VITE_LIVE_ENABLED=true\n')
    assert.equal(localLiveEnabled(root), true)
    writeFileSync(join(root, '.env.development'), 'VITE_LIVE_ENABLED=false\n')
    assert.equal(localLiveEnabled(root), false)
    writeFileSync(join(root, '.env.development.local'), 'VITE_LIVE_ENABLED=true\n')
    assert.equal(localLiveEnabled(root), true)
    process.env.VITE_LIVE_ENABLED = 'false'
    assert.equal(localLiveEnabled(root), false)
  } finally {
    if (previous === undefined) delete process.env.VITE_LIVE_ENABLED
    else process.env.VITE_LIVE_ENABLED = previous
    rmSync(root, { recursive: true, force: true })
  }
})

test('기본 전환은 실행 중인 소유 Live만 축소하고 없거나 0 또는 외부 리소스는 보존한다', () => {
  assert.equal(shouldSuspendLive(null), false)
  assert.equal(
    shouldSuspendLive({
      metadata: { labels: { 'app.kubernetes.io/managed-by': 'other' } },
      spec: { replicas: 1 },
    }),
    false,
  )
  assert.equal(
    shouldSuspendLive({
      metadata: { labels: { 'app.kubernetes.io/managed-by': managedBy } },
      spec: { replicas: 0 },
    }),
    false,
  )
  assert.equal(
    shouldSuspendLive({
      metadata: { labels: { 'app.kubernetes.io/managed-by': managedBy } },
      spec: { replicas: 1 },
    }),
    true,
  )
})

test('기본 kind는 회원·상품·거래를 선택하고 방송 모드는 무호출 홈을 선택하지 않는다', () => {
  assert.deepEqual(e2eSelection(undefined, false).testMatch, [
    '**/shopping/kind-home.spec.ts',
    '**/kind-shopping.spec.ts',
  ])
  assert.deepEqual(e2eSelection(undefined, true).testMatch, [
    '**/kind-shopping.spec.ts',
    '**/live/kind.spec.ts',
    '**/likes/kind.spec.ts',
  ])
  assert.deepEqual(e2eSelection('payment', true).testMatch, [
    '**/shopping/purchase.spec.ts',
    '**/payment/*.spec.ts',
  ])
  for (const mode of ['features', 'integration', 'prism']) {
    assert.ok(e2eSelection(mode, false).grepInvert?.test('@live 방송'))
    assert.equal(e2eSelection(mode, true).grepInvert, undefined)
  }
  assert.equal((config.webServer as { reuseExistingServer: boolean }).reuseExistingServer, false)
  assert.equal(config.projects?.[0].metadata?.liveEnabled, localLiveEnabled())
  assert.equal(uiConfig.projects?.[0].metadata?.liveEnabled, true)
})
