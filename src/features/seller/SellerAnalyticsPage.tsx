import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { Alert, Chip, Input, ResultState, Skeleton } from '../../components/ui'
import { PERIOD_MAX_DAYS } from '../../domain/sellerMetrics'
import { useAsync } from '../../hooks/useAsync'
import { formatPrice, kstToday, shiftDate } from '../../lib/format'
import { SellerSection } from './components/SellerSection'
import seller from './seller.module.css'
import table from './table.module.css'
import styles from './SellerAnalyticsPage.module.css'

const PRESETS = [{ days: 1, label: '오늘' }, { days: 7, label: '7일' }, { days: 30, label: '30일' }, { days: 90, label: '90일' }]

function periodError(from: string, to: string) {
  if (!from || !to) return '조회 기간을 선택해 주세요.'
  if (from > to) return '시작일이 종료일보다 늦어요.'
  if (shiftDate(from, PERIOD_MAX_DAYS - 1) < to) return `기간은 최대 ${PERIOD_MAX_DAYS}일까지 조회할 수 있어요.`
  return ''
}

export function SellerAnalyticsPage() {
  const today = kstToday()
  const [from, setFrom] = useState(() => shiftDate(today, -6)); const [to, setTo] = useState(today)
  const error = periodError(from, to)
  return <>
    <div className={seller.pageTitle}><h1 className="t-h1">매출 분석</h1></div>
    <div className={styles.period}>
      <div className={seller.chips}>{PRESETS.map(({ days, label }) => {
        const start = shiftDate(today, 1 - days)
        return <Chip key={days} selected={from === start && to === today} onClick={() => { setFrom(start); setTo(today) }}>{label}</Chip>
      })}</div>
      <div className={styles.dates}>
        <Input label="시작일" type="date" compact value={from} max={to || today} onChange={e => setFrom(e.target.value)} />
        <span aria-hidden="true">~</span>
        <Input label="종료일" type="date" compact value={to} min={from} max={today} onChange={e => setTo(e.target.value)} />
      </div>
    </div>
    {/* 기간이 바뀌면 이전 기간의 숫자를 남기지 않도록 새로 그린다. */}
    {error ? <Alert type="danger" title={error} /> : <Report key={`${from}~${to}`} from={from} to={to} />}
  </>
}

function Report({ from, to }: { from: string; to: string }) {
  const api = useApi()
  const data = useAsync(async () => {
    const [summary, skus, coupons] = await Promise.all([api.seller.metrics.salesSummary(from, to), api.seller.metrics.skuRankings(from, to), api.seller.metrics.couponPerformance(from, to)])
    return { summary, skus, coupons }
  }, [api, from, to])
  return <AsyncView state={data} skeleton={<Skeleton height={420} />}>{({ summary, skus, coupons }) => <>
    <dl className={styles.summary}>
      <div><dt>순매출</dt><dd>{formatPrice(summary.netSalesAmount)}</dd></div>
      <div><dt>매출</dt><dd>{formatPrice(summary.salesAmount)}</dd></div>
      <div><dt>환불</dt><dd>{formatPrice(summary.refundAmount)}</dd></div>
      <div><dt>주문</dt><dd>{summary.orderCount.toLocaleString()}건</dd></div>
      <div><dt>판매 수량</dt><dd>{summary.quantity.toLocaleString()}개</dd></div>
    </dl>
    <SellerSection title="상품별 판매 순위">
      {!skus.length ? <ResultState type="empty" title="판매 내역이 없어요" /> : <table className={table.table}>
        <thead><tr><th className={`${table.number} ${styles.rank}`}>순위</th><th>상품</th><th className={table.number}>판매 수량</th><th className={table.number}>매출</th><th className={table.number}>환불</th></tr></thead>
        <tbody>{skus.map((sku, index) => <tr key={sku.skuId}>
          <td data-label="순위" className={table.number}>{index + 1}</td>
          <th scope="row"><div><Link to={`/seller/products/${encodeURIComponent(sku.productId)}`} className={table.name}>{sku.productName}</Link>{sku.optionName && <span className={table.sub}>{sku.optionName}</span>}</div></th>
          <td data-label="판매 수량" className={table.number}>{sku.quantity.toLocaleString()}개</td>
          <td data-label="매출" className={table.number}>{formatPrice(sku.salesAmount)}</td>
          <td data-label="환불" className={table.number}>{formatPrice(sku.refundAmount)}</td>
        </tr>)}</tbody>
      </table>}
    </SellerSection>
    <SellerSection title="쿠폰 성과">
      {!coupons.length ? <ResultState type="empty" title="쿠폰 발급·사용 내역이 없어요" /> : <table className={table.table}>
        <thead><tr><th>쿠폰</th><th className={table.number}>발급</th><th className={table.number}>사용</th><th className={table.number}>사용률</th><th className={table.number}>주문</th><th className={table.number}>할인액</th><th className={table.number}>매출</th></tr></thead>
        <tbody>{coupons.map(coupon => <tr key={coupon.couponId}>
          <th scope="row">{coupon.name}</th>
          <td data-label="발급" className={table.number}>{coupon.issuedCount.toLocaleString()}장</td>
          <td data-label="사용" className={table.number}>{coupon.usedCount.toLocaleString()}장</td>
          <td data-label="사용률" className={table.number}>{coupon.issuedCount ? `${Math.round(coupon.usedCount / coupon.issuedCount * 100)}%` : '-'}</td>
          <td data-label="주문" className={table.number}>{coupon.orderCount.toLocaleString()}건</td>
          <td data-label="할인액" className={table.number}>{formatPrice(coupon.discountAmount)}</td>
          <td data-label="매출" className={table.number}>{formatPrice(coupon.salesAmount)}</td>
        </tr>)}</tbody>
      </table>}
    </SellerSection>
  </>}</AsyncView>
}
