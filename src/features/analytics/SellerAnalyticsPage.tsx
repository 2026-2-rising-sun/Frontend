import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { Button, Input, ResultState, Skeleton, StatusBadge, Thumbnail } from '../../components/ui'
import type { AnalyticsOverview, BroadcastReport } from '../../domain/analytics'
import { useAsync } from '../../hooks/useAsync'
import { formatFullDateTime } from '../../lib/format'
import seller from '../seller/seller.module.css'
import { LineChart } from './charts'
import { AnalyticsTabs, Definitions, MetricCard, Pagination, Section, StaleAlert } from './components'
import { changeFrom, formatCount, formatMonthDay } from './metrics'
import styles from './analytics.module.css'

const PAGE_SIZE = 10
/** 추이 그래프에 그릴 최근 방송 수 */
const TREND_SIZE = 30

export function SellerAnalyticsPage() {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const query = params.get('query') ?? ''
  const page = Math.max(0, (Math.trunc(Number(params.get('page'))) || 1) - 1)
  const overview = useAsync(() => api.seller.analytics.overview({ query, page, size: PAGE_SIZE }), [api, query, page])
  const go = (next: { query: string; page: number }) => setParams({ ...(next.query ? { query: next.query } : {}), ...(next.page ? { page: String(next.page + 1) } : {}) })

  return <>
    <header className={seller.pageHead}>
      <p className={seller.eyebrow}>SELLER CENTER</p>
      <div><h1 className="t-h1">방송통계</h1><p className={seller.pageDescription}>진행한 방송의 시청, 매출 지표를 한눈에 확인하세요.</p></div>
    </header>
    <AnalyticsTabs />
    <StaleAlert state={overview} />
    <AsyncView state={overview} skeleton={<Skeleton height={360} radius={14} />}>
      {data => <>
        <LatestPerformance latest={data.latest} previous={data.previous} />
        <ViewTrend />
        <Section title="방송 통계" note="시작한 적 있는 내 방송을 최신순으로 보여줘요."
          aside={<SearchForm key={query} initial={query} onSearch={value => go({ query: value, page: 0 })} />}>
          <BroadcastTable data={data} busy={overview.loading} query={query} page={page} onReset={() => go({ query: '', page: 0 })} />
          <Pagination page={page} totalPages={data.totalPages} onChange={next => go({ query, page: next })} />
        </Section>
      </>}
    </AsyncView>
    <Definitions metrics={['enterCount', 'attributedOrders', 'attributedAmount', 'productOrders', 'productAmount']} />
  </>
}

/** 검색·페이지와 상관없이 최근 방송들의 누적 시청수 흐름 */
function ViewTrend() {
  const api = useApi()
  const recent = useAsync(() => api.seller.analytics.overview({ size: TREND_SIZE }), [api])
  return (
    <Section title="시청 추이" note={`최근 방송(최대 ${TREND_SIZE}개)의 누적 시청수를 방송 순서대로 이었어요. 그래프에 올리거나 좌우 방향키로 방송별 값을 볼 수 있어요.`}>
      <AsyncView state={recent} skeleton={<Skeleton height={260} radius={14} />}>
        {data => <LineChart label="최근 방송 누적 시청수 추이" points={[...data.items].reverse().map(item => ({
          key: item.broadcastId, label: formatMonthDay(item.startedAt), value: item.enterCount, valueText: formatCount(item.enterCount), detail: item.title,
        }))} />}
      </AsyncView>
    </Section>
  )
}

function LatestPerformance({ latest, previous }: { latest: BroadcastReport | null; previous: BroadcastReport | null }) {
  if (!latest) return <Section title="방송 실적"><p className={styles.empty}>종료된 방송이 아직 없어요. 방송이 끝나면 직전 방송 실적이 여기에 표시돼요.</p></Section>
  const change = (key: keyof BroadcastReport['metrics']) => changeFrom(latest.metrics[key], previous?.metrics[key])
  const compare = (key: keyof BroadcastReport['metrics']) => (previous ? { current: latest.metrics[key], previous: previous.metrics[key] } : undefined)
  return (
    <Section title="방송 실적" note="가장 최근에 종료한 방송을 그 직전 종료 방송과 비교해요. 방송 거래는 종료 후 24시간까지 늘어날 수 있어요.">
      <Link to={`/seller/analytics/${latest.broadcastId}`} className={styles.latest}>
        <span className={styles.code}>{latest.broadcastId}</span>
        <strong>{latest.title}</strong>
        <span className={styles.note}>{formatFullDateTime(latest.startedAt)}</span>
      </Link>
      <dl className={styles.cards}>
        <MetricCard metric="enterCount" value={formatCount(latest.metrics.enterCount)} change={change('enterCount')} compare={compare('enterCount')} />
        <MetricCard metric="attributedOrders" value={formatCount(latest.metrics.attributedOrders)} unit="건" change={change('attributedOrders')} compare={compare('attributedOrders')} />
        <MetricCard metric="attributedAmount" value={formatCount(latest.metrics.attributedAmount)} unit="원" change={change('attributedAmount')} compare={compare('attributedAmount')} />
        <MetricCard metric="productOrders" hint="방송 시간 내" value={formatCount(latest.metrics.productOrders)} unit="건" change={change('productOrders')} compare={compare('productOrders')} />
        <MetricCard metric="productAmount" hint="방송 시간 내" value={formatCount(latest.metrics.productAmount)} unit="원" change={change('productAmount')} compare={compare('productAmount')} />
      </dl>
    </Section>
  )
}

function SearchForm({ initial, onSearch }: { initial: string; onSearch: (value: string) => void }) {
  const [value, setValue] = useState(initial)
  const submit = (event: FormEvent) => { event.preventDefault(); onSearch(value.trim()) }
  return (
    <form role="search" className={styles.search} onSubmit={submit}>
      <Input label="방송명 검색" type="search" value={value} onChange={event => setValue(event.target.value)} placeholder="방송명을 입력해 주세요." />
      <Button type="submit" variant="secondary">검색</Button>
    </form>
  )
}

function BroadcastTable({ data, busy, query, page, onReset }: { data: AnalyticsOverview; busy: boolean; query: string; page: number; onReset: () => void }) {
  if (!data.items.length) {
    if (busy) return <Skeleton height={240} radius={14} />
    return <ResultState type="empty" title={query ? '검색 결과가 없어요' : page ? '이 페이지에는 방송이 없어요' : '통계를 볼 방송이 아직 없어요'}
      action={query || page ? <Button variant="secondary" onClick={onReset}>전체 목록 보기</Button> : undefined} />
  }
  return (
    <div className={`${styles.tableScroll} ${busy ? styles.busy : ''}`} aria-busy={busy}>
      <table className={`${styles.table} ${styles.broadcasts}`}>
        <caption className={styles.srOnly}>방송 통계 목록, 총 {formatCount(data.totalElements)}개</caption>
        <thead><tr><th scope="col">썸네일</th><th scope="col">방송코드</th><th scope="col">방송명</th><th scope="col">시작 일시</th><th scope="col" className={styles.number}>총 누적 시청수</th><th scope="col">통계 상세</th></tr></thead>
        <tbody>
          {data.items.map(item => (
            <tr key={item.broadcastId}>
              <td className={styles.cellThumb}><Thumbnail src={item.thumbnailUrl} alt="" className={styles.thumb} /></td>
              <td className={styles.cellCode} data-label="방송코드">{item.broadcastId}</td>
              <td className={styles.cellTitle}><span>{item.title}</span>{item.status === 'LIVE' && <StatusBadge status="live" />}</td>
              <td className={styles.cellDate} data-label="시작">{formatFullDateTime(item.startedAt)}</td>
              <td className={`${styles.number} ${styles.cellCount}`} data-label="누적 시청수">{formatCount(item.enterCount)}</td>
              <td className={styles.cellLink}><Link to={`/seller/analytics/${item.broadcastId}`} className={styles.detailLink} aria-label={`${item.title} 통계 상세`}>통계 상세</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
