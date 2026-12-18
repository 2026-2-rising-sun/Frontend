import { execFileSync } from 'node:child_process'

// 로컬 Infra PostgreSQL 컨테이너에서 이번 테스트가 만든 주문서 한 건의 결제 완료 시각(orders.paid_at)만 옮긴다(환불 기간 168시간 판정용).
// 비밀번호는 쓰지 않고 컨테이너 안의 POSTGRES_USER로 로컬 소켓에 붙는다.
export function ageApproval(groupNumber: string, hours: number) {
  const isInvalidInput = !/^[A-Za-z0-9-]+$/.test(groupNumber) || !Number.isInteger(hours)
  if (isInvalidInput) throw new Error('잘못된 주문서 번호나 시간')
  const container = process.env.E2E_POSTGRES_CONTAINER ?? 'shoppinglive-postgres'
  const sql = `UPDATE orders SET paid_at = paid_at - interval '${hours} hours' WHERE order_number = '${groupNumber}' AND paid_at IS NOT NULL`
  const out = execFileSync(
    'docker',
    [
      'exec',
      container,
      'sh',
      '-c',
      'psql -U "$POSTGRES_USER" -d commercecore -v ON_ERROR_STOP=1 -Atc "$0"',
      sql,
    ],
    { encoding: 'utf8' },
  )
  if (out.trim() !== 'UPDATE 1') throw new Error(`승인 시각을 옮기지 못했어요: ${out.trim()}`)
}

/** Core DB 의 SKU 재고(available). Catalog 사본은 늦게 따라오므로 환불 뒤 재고 복원은 원본으로 확인한다. */
export function skuAvailable(skuId: number) {
  if (!Number.isInteger(skuId)) throw new Error('잘못된 SKU')
  const container = process.env.E2E_POSTGRES_CONTAINER ?? 'shoppinglive-postgres'
  const out = execFileSync('docker', ['exec', container, 'sh', '-c', 'psql -U "$POSTGRES_USER" -d commercecore -v ON_ERROR_STOP=1 -Atc "$0"', `SELECT available FROM sku WHERE sku_id = ${skuId}`], { encoding: 'utf8' })
  return Number(out.trim())
}
