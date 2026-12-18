import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import viteConfig from '../vite.config'
import { localServices, servicePorts } from '../scripts/services'
import { createHttpApi } from '../src/api/http'
import { product, sellerProduct } from '../src/api/http/mappers'

Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })

test('공개 프록시의 고정 포트와 경로를 유지하고 Payment는 내부 서비스로 둔다', async () => {
  assert.deepEqual(servicePorts, { member: 8081, catalog: 8082, commercecore: 8083, live: 8084, notification: 8085, payment: 8086, analytics: 8087 })
  const config = await viteConfig({ command: 'serve', mode: 'development' })
  const proxies = config.server!.proxy!
  assert.deepEqual(Object.keys(proxies), ['/api/member', '/api/catalog', '/api/commercecore', '/api/live', '/api/notification', '/api/analytics'])
  for (const [name, port] of Object.entries(servicePorts)) {
    if (name === 'payment') continue
    const proxy = proxies[`/api/${name}`]
    assert.ok(typeof proxy !== 'string')
    assert.equal(proxy.target, process.env[`${name.toUpperCase()}_URL`] ?? `http://127.0.0.1:${port}`)
    assert.equal(proxy.rewrite!(`/api/${name}/v1/example?size=2`), '/v1/example?size=2')
  }
})

test('공개 상품과 판매자 상품의 이미지 URL을 변경 없이 표시한다', () => {
  const dto = { productId: 1, name: '상품', mainImageUrl: '/api/commercecore/v1/product-images/9', salesStatus: 'ON_SALE', price: 1000 }
  assert.equal(product(dto).imageUrl, dto.mainImageUrl)
  assert.equal(sellerProduct({ ...dto, version: 1, description: '', status: 'ON_SALE', skus: [] }).imageUrl, dto.mainImageUrl)
})

test('옛 결제 방식 API(결제 묶음·단건 주문)는 클라이언트에 없다', () => {
  const api = createHttpApi('http://localhost/api')
  assert.equal('payments' in api, false)
  assert.equal('paymentGroups' in api, false)
  assert.equal('orderSheets' in api, false)
  assert.deepEqual(Object.keys(api.orders).sort(), ['approve', 'changeItems', 'checkout', 'create', 'get', 'list'])
  assert.equal('order' in api.cart, false)
})

test('로컬은 여섯 앱으로 실행하고 명시적으로 선택할 때만 Live를 포함한다', () => {
  assert.deepEqual(localServices(false), ['member', 'catalog', 'commercecore', 'notification', 'payment', 'analytics'])
  assert.deepEqual(localServices(true), Object.keys(servicePorts))
})
