import assert from 'node:assert/strict'
import { test } from 'node:test'
import { axisTicks, changeRate, previousPeriod, productSales, trendPeriods } from '../src/domain/sellerMetrics'
import { shiftDate } from '../src/lib/format'

test('직전 기간은 바로 앞의 같은 길이다', () => {
  assert.deepEqual(previousPeriod({ from: '2026-12-13', to: '2026-12-19' }), { from: '2026-12-06', to: '2026-12-12' })
  assert.deepEqual(previousPeriod({ from: '2026-12-19', to: '2026-12-19' }), { from: '2026-12-18', to: '2026-12-18' })
})

test('추이 구간은 기간을 빠짐없이 겹치지 않게 덮고 14개를 넘지 않는다', () => {
  for (let days = 1; days <= 92; days++) {
    const to = '2026-12-19', from = shiftDate(to, 1 - days), periods = trendPeriods({ from, to })
    assert.ok(periods.length <= 14, `${days}일: ${periods.length}개`)
    assert.equal(periods[0].from, from); assert.equal(periods.at(-1)!.to, to)
    periods.slice(1).forEach((period, index) => assert.equal(period.from, shiftDate(periods[index].to, 1)))
  }
  assert.equal(trendPeriods({ from: '2026-12-13', to: '2026-12-19' }).length, 7)
})

test('증감률은 이전 값이 없으면 내지 않는다', () => {
  assert.equal(changeRate(150, 100), 50); assert.equal(changeRate(0, 100), -100); assert.equal(changeRate(100, 0), null)
})

test('옵션별 매출을 상품별로 합쳐 큰 순서로 놓는다', () => {
  const sku = (skuId: string, productId: string, salesAmount: number) => ({ skuId, productId, productName: productId, optionName: '', quantity: 1, salesAmount, refundAmount: 0 })
  assert.deepEqual(productSales([sku('1', 'a', 500), sku('2', 'b', 300), sku('3', 'b', 400)]).map(p => [p.productId, p.salesAmount]), [['b', 700], ['a', 500]])
})

test('세로축 눈금은 0에서 시작해 최댓값을 덮는다', () => {
  assert.deepEqual(axisTicks(0), [0, 1]); assert.deepEqual(axisTicks(480000), [0, 200000, 400000, 600000])
  for (const max of [1, 7, 999, 12345, 9999999]) { const ticks = axisTicks(max); assert.equal(ticks[0], 0); assert.ok(ticks.at(-1)! >= max); assert.ok(ticks.length <= 6) }
})
