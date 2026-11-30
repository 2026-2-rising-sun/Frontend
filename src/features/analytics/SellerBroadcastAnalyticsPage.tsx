import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { Skeleton, StatusBadge, liveBadge } from '../../components/ui'
import type { BroadcastAnalytics, ProductPerformance } from '../../domain/analytics'
import { useAsync } from '../../hooks/useAsync'
import { formatFullDateTime } from '../../lib/format'
import seller from '../seller/seller.module.css'
import { PairBars } from './charts'
import { Definitions, MetricCard, Section, SortHeader, StaleAlert } from './components'
import { formatCount, formatDuration, sortRows, type Sort } from './metrics'
import { RetentionChart } from './RetentionChart'
import styles from './analytics.module.css'

export function SellerBroadcastAnalyticsPage() {
  const { broadcastId = '' } = useParams()
  return <Report key={broadcastId} broadcastId={broadcastId} />
}

function Report({ broadcastId }: { broadcastId: string }) {
  const api = useApi()
  const report = useAsync(() => api.seller.analytics.broadcast(broadcastId), [api, broadcastId])
  return <>
    <Link to="/seller/analytics" className={seller.back}>← 방송통계 목록</Link>
    <StaleAlert state={report} />
    <AsyncView state={report} skeleton={<Skeleton height={480} radius={14} />}>{data => <ReportBody data={data} />}</AsyncView>
    <Definitions metrics={['attributedAmount', 'attributedOrders', 'attributedQuantity', 'productAmount', 'productOrders', 'productQuantity', 'enterCount', 'viewerCount', 'likeCount', 'chatCount', 'avgWatchSeconds', 'alertCount', 'shareCount']} />
  </>
}

function ReportBody({ data: { broadcast, metrics, products, retention } }: { data: BroadcastAnalytics }) {
  return <>
    <header className={styles.reportHead}>
      <div className={styles.reportTitle}>
        <span className={styles.code}>{broadcast.broadcastId}</span>
        <h1 className="t-h3">{broadcast.title}</h1>
        <StatusBadge status={liveBadge(broadcast.status)} />
      </div>
      <p className={styles.note}>
        방송 시간 {formatFullDateTime(broadcast.startedAt)} ~ {broadcast.endedAt ? formatFullDateTime(broadcast.endedAt) : '진행 중'}
      </p>
      <Link to={`/seller/lives/${broadcast.broadcastId}`} className={styles.detailLink}>방송 콘솔 이동 →</Link>
    </header>
    {broadcast.status === 'LIVE' && <p className={styles.note} role="status">진행 중인 방송이라 값이 계속 바뀔 수 있어요.</p>}

    <Section title="매출 통계" note="방송 거래는 방송 상품 클릭 후 24시간 안의 주문, 상품 총 거래는 방송 시간 중 결제된 주문이에요. 내 상품만 집계해요.">
      <dl className={`${styles.cards} ${styles.three}`}>
        <MetricCard metric="attributedAmount" value={formatCount(metrics.attributedAmount)} unit="원" />
        <MetricCard metric="attributedOrders" value={formatCount(metrics.attributedOrders)} unit="건" />
        <MetricCard metric="attributedQuantity" value={formatCount(metrics.attributedQuantity)} unit="개" />
        <MetricCard metric="productAmount" hint="방송 시간 내" value={formatCount(metrics.productAmount)} unit="원" />
        <MetricCard metric="productOrders" hint="방송 시간 내" value={formatCount(metrics.productOrders)} unit="건" />
        <MetricCard metric="productQuantity" hint="방송 시간 내" value={formatCount(metrics.productQuantity)} unit="개" />
      </dl>
    </Section>

    <Section title="상품별 실적" note="그래프는 상품별 방송 거래액과 상품 총 거래액, 표는 열 이름을 누르면 정렬해요.">
      {products.length > 0 && <PairBars label="상품별 거래액" series={['방송 거래액', '상품 총 거래액']} format={value => `${formatCount(value)}원`}
        rows={[...products].sort((a, b) => b.productAmount - a.productAmount).map(product => ({ key: product.productId, label: product.name, values: [product.attributedAmount, product.productAmount] }))} />}
      <ProductTable products={products} />
    </Section>

    <Section title="시청 통계" note="방송 화면에서 발생한 값이에요. 시청 지표는 방송 전체 값이에요.">
      <dl className={`${styles.cards} ${styles.four}`}>
        <MetricCard metric="enterCount" value={formatCount(metrics.enterCount)} />
        <MetricCard metric="viewerCount" value={formatCount(metrics.viewerCount)} unit="명" />
        <MetricCard metric="likeCount" value={formatCount(metrics.likeCount)} />
        <MetricCard metric="chatCount" value={formatCount(metrics.chatCount)} />
        <MetricCard metric="avgWatchSeconds" hint="분:초" value={formatDuration(metrics.avgWatchSeconds)} />
        <MetricCard metric="alertCount" value={formatCount(metrics.alertCount)} />
        <MetricCard metric="shareCount" value={formatCount(metrics.shareCount)} />
      </dl>
    </Section>

    <Section title="시청 유지 곡선" note="입장 후 해당 분을 넘겨 계속 본 시청 수예요.">
      <RetentionChart points={retention} />
    </Section>
  </>
}

const PRODUCT_COLUMNS = [
  ['attributedAmount', '방송 거래액'],
  ['attributedOrders', '방송 거래 건수'],
  ['attributedQuantity', '방송 거래 상품 수량'],
  ['productAmount', '상품 총 거래액'],
  ['productOrders', '상품 총 거래 건수'],
  ['productQuantity', '상품 총 거래 상품 수량'],
  ['impressions', '노출'],
  ['detailClicks', '상세 클릭'],
  ['buyClicks', '구매 클릭'],
] as const

function ProductTable({ products }: { products: ProductPerformance[] }) {
  const [sort, setSort] = useState<Sort<keyof ProductPerformance> | null>(null)
  if (!products.length) return <p className={styles.empty}>이 방송에 연결된 내 상품이 없어요.</p>
  return (
    <div className={styles.tableScroll} tabIndex={0} role="group" aria-label="상품별 실적 표">
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">NO</th>
            <SortHeader column="productId" label="상품번호" sort={sort} onSort={setSort} />
            <SortHeader column="name" label="상품명" sort={sort} onSort={setSort} className={styles.sticky} />
            {PRODUCT_COLUMNS.map(([key, label]) => <SortHeader key={key} column={key} label={label} sort={sort} onSort={setSort} className={styles.number} />)}
          </tr>
        </thead>
        <tbody>
          {sortRows(products, sort).map((product, index) => (
            <tr key={product.productId}>
              <td>{index + 1}</td>
              <td><Link to={`/seller/products/${product.productId}`} className={styles.detailLink}>{product.productId}</Link></td>
              <th scope="row" className={`${styles.sticky} ${styles.name}`}>{product.name}</th>
              {PRODUCT_COLUMNS.map(([key]) => <td key={key} className={styles.number}>{formatCount(product[key])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
