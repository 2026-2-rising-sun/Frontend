import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { ANONYMOUS } from '@tosspayments/tosspayments-sdk'
import {
  isValidWidgetConfiguration,
  widgetConfigurationFromKey,
} from '../src/features/commerce/tossWidgetConfiguration'

const clientKey = 'test_gck_unit-test-dummy'

test('비회원 ANONYMOUS 고객키를 허용하고 위젯 공개키가 아니면 거부한다', () => {
  assert.equal(ANONYMOUS, '@@ANONYMOUS')
  assert.equal(isValidWidgetConfiguration({ clientKey, customerKey: ANONYMOUS }), true)
  assert.equal(
    isValidWidgetConfiguration({ clientKey: 'live_gck_x', customerKey: ANONYMOUS }),
    true,
  )
  assert.equal(
    isValidWidgetConfiguration({ clientKey, customerKey: 'member-opaque-key-0123456789' }),
    true,
  )
  for (const wrong of ['test_ck_unit-test-dummy', 'test_gsk_x', 'live_sk_x', '', 'gck_x'])
    assert.equal(
      isValidWidgetConfiguration({ clientKey: wrong, customerKey: ANONYMOUS }),
      false,
      wrong,
    )
  for (const wrong of ['ANONYMOUS', '@@anonymous', 'short', ''])
    assert.equal(isValidWidgetConfiguration({ clientKey, customerKey: wrong }), false, wrong)
})

test('공개키가 있으면 ANONYMOUS 위젯 설정을, 없으면 설정 없이 기존 경로를 쓴다', async () => {
  const { paymentWidgetConfiguration } = widgetConfigurationFromKey(clientKey)
  assert.deepEqual(await paymentWidgetConfiguration?.('member-1'), {
    clientKey,
    customerKey: ANONYMOUS,
  })
  assert.deepEqual(widgetConfigurationFromKey(undefined), {})
  assert.deepEqual(widgetConfigurationFromKey(''), {})
})
