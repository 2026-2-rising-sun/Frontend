import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { pushRecent } from '../src/components/recentSearches'

test('최근 검색어는 맨 앞에 쌓이고 중복은 앞으로 옮겨지며 10개까지만 남는다', () => {
  assert.deepEqual(pushRecent(['b', 'a'], 'a'), ['a', 'b'])
  const full = Array.from({ length: 10 }, (_, i) => `t${i}`)
  const next = pushRecent(full, 'new')
  assert.equal(next.length, 10)
  assert.deepEqual([next[0], next.at(-1)], ['new', 't8'])
})
