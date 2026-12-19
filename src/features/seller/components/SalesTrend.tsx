import { useState } from 'react'
import { useApi } from '../../../app/apiContext'
import { AsyncView } from '../../../components/AsyncView'
import { Skeleton } from '../../../components/ui'
import { axisTicks, trendPeriods, type SalesPoint } from '../../../domain/sellerMetrics'
import { useAsync } from '../../../hooks/useAsync'
import { formatPrice } from '../../../lib/format'
import { SellerSection } from './SellerSection'
import styles from './SalesTrend.module.css'

const shortDate = (date: string) => { const [, month, day] = date.split('-').map(Number); return `${month}/${day}` }
const periodLabel = ({ from, to }: SalesPoint) => from === to ? shortDate(from) : `${shortDate(from)}~${shortDate(to)}`
const axisPrice = (value: number) => value >= 10000 ? `${(value / 10000).toLocaleString('ko-KR')}만` : value.toLocaleString('ko-KR')

/** 기간 안의 매출 흐름. 요약 숫자와 따로 불러서 그래프가 늦거나 실패해도 요약은 먼저 보인다. */
export function SalesTrend({ from, to }: { from: string; to: string }) {
  const api = useApi()
  const periods = trendPeriods({ from, to })
  const points = useAsync<SalesPoint[]>(() => Promise.all(periods.map(async period => ({ ...period, summary: await api.seller.metrics.salesSummary(period.from, period.to) }))), [api, from, to])
  const grouped = periods.some(period => period.from !== period.to)
  return <SellerSection title="매출 추이" description={grouped ? '며칠씩 묶은 매출이에요.' : '날짜별 매출이에요.'}>
    <AsyncView state={points} skeleton={<Skeleton height={240} />}>{data => <Chart points={data} />}</AsyncView>
  </SellerSection>
}

function Chart({ points }: { points: SalesPoint[] }) {
  const [active, setActive] = useState<number>()
  const ticks = axisTicks(Math.max(...points.map(point => point.summary.salesAmount)))
  const top = ticks[ticks.length - 1]
  // 가로는 구간의 가운데, 세로는 0~100%로 놓는다. 글자는 SVG 밖에 두어 폭이 바뀌어도 찌그러지지 않는다.
  const x = (index: number) => (index + .5) / points.length * 100
  const y = (value: number) => 100 - value / top * 100
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(index)} ${y(point.summary.salesAmount)}`).join(' ')
  const shown = active === undefined ? undefined : points[active]
  return <div className={styles.chart}>
    <div className={styles.axis} aria-hidden="true">{ticks.map(tick => <span key={tick} style={{ top: `${y(tick)}%` }}>{axisPrice(tick)}</span>)}</div>
    <div className={styles.plot} onPointerLeave={() => setActive(undefined)}>
      {ticks.map(tick => <i key={tick} className={styles.grid} style={{ top: `${y(tick)}%` }} />)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path className={styles.area} d={`${line} L${x(points.length - 1)} 100 L${x(0)} 100 Z`} />
        <path className={styles.line} d={line} vectorEffect="non-scaling-stroke" />
      </svg>
      {active !== undefined && <i className={styles.crosshair} style={{ left: `${x(active)}%` }} />}
      {points.map((point, index) => <i key={point.from} className={styles.dot} data-active={index === active || undefined} style={{ left: `${x(index)}%`, top: `${y(point.summary.salesAmount)}%` }} />)}
      <div className={styles.hits} aria-hidden="true">{points.map((point, index) => <span key={point.from} onPointerEnter={() => setActive(index)} onPointerDown={() => setActive(index)} />)}</div>
      {shown && <div className={styles.tooltip} aria-hidden="true" data-side={x(active!) > 60 ? 'left' : 'right'} style={{ left: `${x(active!)}%` }}>
        <p>{periodLabel(shown)}</p>
        <strong>{formatPrice(shown.summary.salesAmount)}</strong>
        <span>환불 {formatPrice(shown.summary.refundAmount)} · 주문 {shown.summary.orderCount.toLocaleString()}건</span>
      </div>}
    </div>
    <div className={styles.labels} aria-hidden="true">{points.map((point, index) => <span key={point.from} data-minor={(points.length - 1 - index) % 2 === 1 || undefined}>{shortDate(point.to)}</span>)}</div>
    {/* 그래프와 같은 값을 화면 낭독기에는 표로 준다. */}
    <table className="sr-only"><caption>매출 추이</caption>
      <thead><tr><th>기간</th><th>매출</th><th>환불</th><th>주문</th></tr></thead>
      <tbody>{points.map(point => <tr key={point.from}><th scope="row">{periodLabel(point)}</th><td>{formatPrice(point.summary.salesAmount)}</td><td>{formatPrice(point.summary.refundAmount)}</td><td>{point.summary.orderCount.toLocaleString()}건</td></tr>)}</tbody>
    </table>
  </div>
}
