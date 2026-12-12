// 수동 QA용 로컬 PG 인증 대역(127.0.0.1:57040). 실제 PG 인증이 아니다.
// 주문서 URL에 ?authDoubleScenario=declined|pending|late, ?authDoubleOutcome=cancelled|failed 를 붙여 시나리오를 고른다.
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
const prefix = { normal: 'qa', declined: 'pk-decline', pending: 'pk-slow', late: 'pk-5xx' }
createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.end()
  if (req.method !== 'POST' || req.url !== '/fixture/authentications') { res.statusCode = 404; return res.end() }
  let body = ''; req.on('data', c => { body += c }); req.on('end', () => {
    const { pgOrderId, amount, scenario = 'normal', outcome = 'authenticated' } = JSON.parse(body || '{}')
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ label: 'PG_AUTH_DOUBLE', outcome, paymentKey: `${prefix[scenario] ?? 'qa'}-${randomUUID()}`, orderId: pgOrderId, amount }))
  })
}).listen(57040, '127.0.0.1', () => console.log('auth double on http://127.0.0.1:57040'))
